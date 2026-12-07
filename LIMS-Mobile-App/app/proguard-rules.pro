# Keep OkHttp & Kotlin metadata intact for release builds
-dontwarn okhttp3.**
-dontwarn okio.**

# Tink compile-time ErrorProne annotations referenced by androidx.security:security-crypto
-dontwarn com.google.errorprone.annotations.CanIgnoreReturnValue
-dontwarn com.google.errorprone.annotations.CheckReturnValue
-dontwarn com.google.errorprone.annotations.Immutable
-dontwarn com.google.errorprone.annotations.RestrictedApi

