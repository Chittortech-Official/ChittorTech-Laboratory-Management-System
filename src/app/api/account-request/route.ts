import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { checkIpRateLimit, getClientIp } from '@/lib/auth/loginSecurity';
import { sendAccountRequestEmails } from '@/lib/mail/mailer';
import { AccountRequestPayload } from '@/types';

export async function POST(request: Request) {
  try {
    const ipRate = await checkIpRateLimit(getClientIp(request));
    if (!ipRate.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: `Too many requests from your network. Please wait ${ipRate.retryAfterSeconds} seconds and try again.`,
        },
        { status: 429 }
      );
    }

    const payload: AccountRequestPayload = await request.json();

    // 1. Server-side validation
    if (!payload.fullName || !payload.workEmail || !payload.companyName || !payload.plantName) {
      return NextResponse.json(
        { success: false, error: 'Required fields missing from account request submission.' },
        { status: 400 }
      );
    }

    // Email format validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(payload.workEmail.trim())) {
      return NextResponse.json(
        { success: false, error: 'Invalid email address provided.' },
        { status: 400 }
      );
    }

    // 2. Save request in Supabase database (INSERT webhook handles applicant & admin emails)
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

    if (!supabaseUrl || !supabaseKey) {
      return NextResponse.json(
        { success: false, error: 'Database service is not configured on server.' },
        { status: 500 }
      );
    }

    const supabase = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false },
    });

    const normalizedEmail = payload.workEmail.trim().toLowerCase();

    const { data: existingPending } = await supabase
      .from('account_requests')
      .select('id')
      .eq('work_email', normalizedEmail)
      .eq('status', 'pending')
      .maybeSingle();

    if (existingPending) {
      return NextResponse.json(
        {
          success: false,
          code: 'DUPLICATE_PENDING_REQUEST',
          error: 'A pending account request for this work email already exists. Please wait for QA Manager review.',
        },
        { status: 409 }
      );
    }

    const { data, error: dbError } = await supabase
      .from('account_requests')
      .insert([
        {
          full_name: payload.fullName.trim(),
          work_email: normalizedEmail,
          company_name: payload.companyName.trim(),
          plant_name: payload.plantName.trim(),
          designation: payload.designation ? payload.designation.trim() : null,
          phone: payload.phone ? payload.phone.trim() : null,
          city: payload.city ? payload.city.trim() : null,
          state: payload.state ? payload.state.trim() : null,
          reason: payload.reason ? payload.reason.trim() : null,
          status: 'pending',
        },
      ])
      .select('id, created_at')
      .single();

    if (dbError || !data) {
      console.error('Supabase account_requests insert error:', dbError?.message);
      return NextResponse.json(
        { success: false, error: 'Failed to save account request in database.' },
        { status: 500 }
      );
    }

    // 3. Claim idempotency key in notification log & dispatch applicant + admin emails directly
    const eventKey = `INSERT:${data.id}`;
    let logId: string | undefined;
    let shouldSend = true;

    const { data: logRow, error: logErr } = await supabase
      .from('account_request_notifications_log')
      .insert([
        {
          account_request_id: data.id,
          event_key: eventKey,
          event_type: 'INSERT',
          recipient_email: normalizedEmail,
          status: 'processing',
        },
      ])
      .select('id')
      .single();

    if (logErr) {
      if (logErr.code === '23505') {
        shouldSend = false; // Already claimed by webhook or another worker
      }
    } else if (logRow?.id) {
      logId = logRow.id;
    }

    let emailSent = false;
    let applicantSent = false;
    let adminSent = false;
    let emailError: string | null = null;

    if (shouldSend) {
      const submittedAt = new Date(data.created_at || Date.now()).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        dateStyle: 'medium',
        timeStyle: 'short',
      });

      const mailRes = await sendAccountRequestEmails(
        {
          fullName: payload.fullName.trim(),
          workEmail: normalizedEmail,
          companyName: payload.companyName.trim(),
          plantName: payload.plantName.trim(),
          designation: payload.designation ? payload.designation.trim() : 'N/A',
          phone: payload.phone ? payload.phone.trim() : 'N/A',
          city: payload.city ? payload.city.trim() : 'N/A',
          state: payload.state ? payload.state.trim() : 'N/A',
          reason: payload.reason ? payload.reason.trim() : 'N/A',
        },
        {
          id: data.id,
          status: 'Pending QA Manager Approval',
          createdAt: submittedAt,
        }
      );

      emailSent = mailRes.success;
      applicantSent = Boolean(mailRes.applicantSent);
      adminSent = Boolean(mailRes.adminSent);
      emailError = mailRes.error || null;

      if (logId) {
        await supabase
          .from('account_request_notifications_log')
          .update({
            status: mailRes.success ? 'sent' : 'failed',
            error_message: emailError ? emailError.slice(0, 500) : null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', logId);
      }
    }

    return NextResponse.json({
      success: true,
      requestId: data.id,
      dbSaved: true,
      emailSent,
      applicantSent,
      adminSent,
      emailError,
      message: emailSent
        ? 'Your Account Request has been submitted successfully. A confirmation email has been sent to your registered work email address.'
        : 'Your Account Request has been saved for QA Manager review, but email confirmation delivery encountered an issue.',
    });
  } catch (error: any) {
    console.error('Account request route error:', error?.message || error);
    return NextResponse.json(
      { success: false, error: 'Internal server error processing request.' },
      { status: 500 }
    );
  }
}
