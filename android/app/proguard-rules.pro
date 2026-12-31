# Keep JavaScriptInterface methods
-keepclassmembers class com.ezpos.kasir.MainActivity$EzPosAndroidBridge {
    @android.webkit.JavascriptInterface <methods>;
}
