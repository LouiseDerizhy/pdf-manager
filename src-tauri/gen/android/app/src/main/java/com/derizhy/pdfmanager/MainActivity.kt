package com.derizhy.pdfmanager

import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.ViewTreeObserver
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.annotation.RequiresApi
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

// The system splash is let go after this long even if the page never says it is ready (a
// script failed to load); the web launch screen or the error is then what shows.
private const val SPLASH_TIMEOUT_MS = 6000L

// How long to wait for the WebView to report the ready page as drawable.
private const val VISUAL_STATE_TIMEOUT_MS = 500L

class MainActivity : TauriActivity() {
  // The app has drawn its first screen: the system splash may go.
  private var appReady = false

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // Android WebView reports no bottom safe-area inset for the gesture/navigation bar,
    // so keep the web content out of the system bars natively. The padding shows the
    // window background (white / black, see themes.xml), matching the monochrome UI.
    val root = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      )
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) holdSystemSplash(root)
  }

  // Android 12+: keep the system splash up until the app is ready, so it is the only launch
  // screen. Without this it goes at the activity's first frame, while the WebView is still
  // empty: a blank screen, then the web launch screen, then the app. It stays for as long
  // as no frame is drawn; the page loads and runs meanwhile.
  @RequiresApi(Build.VERSION_CODES.S)
  private fun holdSystemSplash(content: View) {
    content.viewTreeObserver.addOnPreDrawListener(object : ViewTreeObserver.OnPreDrawListener {
      override fun onPreDraw(): Boolean {
        if (!appReady) return false
        content.viewTreeObserver.removeOnPreDrawListener(this)
        return true
      }
    })
    content.postDelayed({ appReady = true }, SPLASH_TIMEOUT_MS)
    // Then drop it in one go: the system's own exit can take the icon away before the rest,
    // leaving an almost blank screen for a moment.
    splashScreen.setOnExitAnimationListener { it.remove() }
  }

  // Called before the first page loads. A WebView is white until its page paints, also in
  // dark mode, so paint it in the splash background (values-night/colors.xml). On Android
  // 12+ the page also gets AndroidLaunch, to say when the system splash may go (see
  // revealApp in src/lib/splash.ts). Older versions have no system splash to hold.
  override fun onWebViewCreate(webView: WebView) {
    webView.setBackgroundColor(getColor(R.color.splash_bg))
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      webView.addJavascriptInterface(LaunchBridge(webView), "AndroidLaunch")
    }
  }

  private inner class LaunchBridge(private val webView: WebView) {
    // The app has mounted. Called on a WebView thread, not the UI thread.
    @JavascriptInterface
    fun ready() {
      webView.post {
        // Let go only once the WebView can draw the page as it is now.
        webView.postVisualStateCallback(0, object : WebView.VisualStateCallback() {
          override fun onComplete(requestId: Long) {
            appReady = true
          }
        })
        webView.postDelayed({ appReady = true }, VISUAL_STATE_TIMEOUT_MS)
      }
    }
  }
}
