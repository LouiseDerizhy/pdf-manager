package com.derizhy.pdfmanager

import android.os.Bundle
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // Android WebView reports no bottom safe-area inset for the gesture/navigation bar,
    // so keep the web content out of the system bars natively. The padding shows the
    // window background (white / black, see themes.xml), matching the monochrome UI.
    val root = findViewById<android.view.View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      )
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }

  // The system splash goes as soon as the activity draws, while the page is still
  // loading. A WebView is white until its page paints, also in dark mode, which showed as
  // a white screen between the system splash and the web one. Paint it in the splash
  // background instead (white, or black in dark mode: values-night/colors.xml).
  override fun onWebViewCreate(webView: WebView) {
    webView.setBackgroundColor(getColor(R.color.splash_bg))
  }
}
