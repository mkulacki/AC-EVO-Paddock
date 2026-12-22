package io.github.mkulacki.paddockdash;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.net.HttpURLConnection;
import java.net.URL;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

/**
 * Curb & Apex dash: the tablet dash Curb & Apex serves on the home network (src/dash.js, public/dash/), full screen.
 *
 * What it adds to the page in a browser: no browser bars, the screen stays on, it finds the PC by itself (UDP,
 * Discovery) and again when the PC's address changes, and it reconnects when Wi-Fi or Curb & Apex come back.
 * Pairing is the page's own: a PIN, or "Open in app" on a paired browser, which opens
 * paddockdash://pair?host=<pc:port>&code=<one-time code>; the page swaps that code for this app's own device key
 * (an HttpOnly cookie in the WebView). The app has no bridge into the page and opens nothing but the PC's dash.
 */
public class MainActivity extends Activity implements Discovery.Listener {
    static final int DEFAULT_PORT = 8090;
    private static final Pattern HOST = Pattern.compile("^[0-9A-Za-z.-]{1,253}(:[0-9]{1,5})?$");
    private static final Pattern CODE = Pattern.compile("^[A-Za-z0-9_-]{16,64}$");
    private static final int BG = 0xff0b0d10, CELL = 0xff1d2128, TEXT = 0xffeceeea, MUTED = 0xff8a918e, ACCENT = 0xff00e5ff, INK = 0xff0c0f14;
    private static final long CHECK_MS = 5000, RETRY_MS = 4000;

    private SharedPreferences prefs;
    private WebView web;
    private View panel;
    private TextView status;
    private LinearLayout foundList;
    private EditText addr;
    private Button backToDash;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Discovery discovery = new Discovery(this);

    private String host;     // what the WebView shows: "192.168.1.20:8090"
    private boolean loaded;  // the dash page is up
    private boolean mainError;
    private int misses;      // checks in a row that Curb & Apex did not answer
    private boolean resumed;
    private long backAt;

    // ------------------------------------------------------------------ life cycle
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = getSharedPreferences("dash", MODE_PRIVATE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        web = new WebView(this);
        setUpWeb();
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        panel = buildPanel();
        root.addView(panel, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        hideBars();
        handle(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handle(intent);
    }

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        web.onResume();
        hideBars();
        ui.removeCallbacks(check);
        ui.postDelayed(check, CHECK_MS);
    }

    @Override
    protected void onPause() {
        resumed = false;
        web.onPause();
        CookieManager.getInstance().flush(); // the device key is kept even if Android stops the app
        ui.removeCallbacks(check);
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        discovery.stop();
        ui.removeCallbacksAndMessages(null);
        io.shutdownNow();
        web.destroy();
        super.onDestroy();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideBars();
    }

    /** Back on the dash shows the connection panel (to change PC); back there closes the app. */
    @Override
    public void onBackPressed() {
        if (panel.getVisibility() != View.VISIBLE && loaded) { showPanel(getString(R.string.app_name) + " is connected to " + host + "."); return; }
        long t = SystemClock.uptimeMillis();
        if (t - backAt < 2000) { finish(); return; }
        backAt = t;
        Toast.makeText(this, "Press back again to close Curb & Apex dash", Toast.LENGTH_SHORT).show();
    }

    // ------------------------------------------------------------------ where to connect
    private void handle(Intent intent) {
        Uri u = intent == null ? null : intent.getData();
        if (u != null && "paddockdash".equals(u.getScheme()) && "pair".equals(u.getHost())) {
            String h = u.getQueryParameter("host"), code = u.getQueryParameter("code");
            if (h != null && HOST.matcher(h).matches() && code != null && CODE.matcher(code).matches()) {
                remember(h);
                open(h, "#handover=" + code);
                return;
            }
        }
        if (host != null) return; // already showing the dash (opened again from the launcher)
        String saved = prefs.getString("host", null);
        if (saved != null) open(saved, "");
        else { showPanel("Looking for Curb & Apex on this network…"); startDiscovery(); }
    }

    private void remember(String h) { prefs.edit().putString("host", h).apply(); }

    private void open(String h, String fragment) {
        host = h;
        loaded = false;
        misses = 0;
        ui.removeCallbacks(retry);
        status.setText("Connecting to " + h + "…");
        web.loadUrl("http://" + h + "/" + fragment);
    }

    /** Curb & Apex is not answering at host: show why, look for it, and keep trying. */
    private void lost(String why) {
        loaded = false;
        showPanel(why);
        startDiscovery();
        ui.removeCallbacks(retry);
        ui.postDelayed(retry, RETRY_MS);
    }

    private void startDiscovery() {
        int port = portOf(host != null ? host : prefs.getString("host", null));
        if (port != DEFAULT_PORT) discovery.start(DEFAULT_PORT, port); else discovery.start(DEFAULT_PORT);
    }

    private static int portOf(String h) {
        if (h == null) return DEFAULT_PORT;
        int i = h.lastIndexOf(':');
        try { return i < 0 ? 80 : Integer.parseInt(h.substring(i + 1)); } catch (NumberFormatException e) { return DEFAULT_PORT; }
    }

    @Override
    public void onFound(List<Discovery.Found> found) {
        foundList.removeAllViews();
        for (final Discovery.Found f : found) {
            Button b = button(f.name + "  ·  " + f.address, f.address.equals(host));
            b.setOnClickListener(v -> { remember(f.address); open(f.address, ""); });
            foundList.addView(b, rowParams());
        }
        if (loaded) return;
        // one PC answered: go there (first start, or the PC got a new address); several: the driver picks
        if (found.size() == 1 && (host == null || !found.get(0).address.equals(host))) {
            remember(found.get(0).address);
            open(found.get(0).address, "");
        } else if (found.size() > 1) {
            status.setText("More than one PC runs Curb & Apex: pick yours.");
        }
    }

    // a dash that is up: is Curb & Apex still there? (3 misses in a row: lost)
    private final Runnable check = new Runnable() {
        @Override public void run() {
            if (!resumed) return;
            if (loaded && host != null) {
                final String h = host;
                io.execute(() -> {
                    final boolean ok = ping(h);
                    ui.post(() -> {
                        if (!h.equals(host) || !loaded) return;
                        if (ok) misses = 0;
                        else if (++misses >= 3) lost("Lost Curb & Apex at " + h + ". Looking for it…");
                    });
                });
            }
            ui.postDelayed(this, CHECK_MS);
        }
    };

    // a dash that is down: try the same address again (Curb & Apex restarted, Wi-Fi back)
    private final Runnable retry = new Runnable() {
        @Override public void run() {
            if (loaded || host == null) return;
            final String h = host;
            io.execute(() -> {
                final boolean ok = ping(h);
                ui.post(() -> {
                    if (loaded || !h.equals(host)) return;
                    if (ok) open(h, ""); else ui.postDelayed(retry, RETRY_MS);
                });
            });
        }
    };

    private static boolean ping(String h) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL("http://" + h + "/manifest.json").openConnection();
            c.setConnectTimeout(2000);
            c.setReadTimeout(2000);
            c.setUseCaches(false);
            return c.getResponseCode() == 200;
        } catch (Exception e) {
            return false;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    // ------------------------------------------------------------------ feedback
    // 0: a button acted (one short buzz), 1: it did not (two). Strong enough to feel through gloves on a tablet motor.
    @SuppressWarnings("deprecation")
    private void haptic(int kind) {
        Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE);
        if (v == null || !v.hasVibrator()) return;
        long[] twice = {0, 45, 70, 45};
        if (Build.VERSION.SDK_INT >= 26) {
            v.vibrate(kind == 1 ? VibrationEffect.createWaveform(twice, -1) : VibrationEffect.createOneShot(35, VibrationEffect.DEFAULT_AMPLITUDE));
        } else if (kind == 1) v.vibrate(twice, -1);
        else v.vibrate(35);
    }

    // ------------------------------------------------------------------ the WebView
    private void setUpWeb() {
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " PaddockDash/" + versionName()); // the page hides its own full-screen button
        web.setBackgroundColor(BG);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        // the dash asks for a buzz when a button acts (WebView has no navigator.vibrate). Only the PC's dash page is ever
        // loaded here (shouldOverrideUrlLoading), and all it can do through this is vibrate.
        web.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void buzz(int kind) { haptic(kind); }
        }, "PaddockApp");
        CookieManager.getInstance().setAcceptCookie(true);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                String hp = u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "");
                return !("http".equals(u.getScheme()) && hp.equalsIgnoreCase(host)); // the PC's dash only
            }

            @Override
            public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) { mainError = false; }

            @Override
            public void onPageFinished(WebView v, String url) {
                if (mainError) return;
                loaded = true;
                misses = 0;
                discovery.stop();
                hidePanel();
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (!r.isForMainFrame()) return;
                mainError = true;
                lost("Can't reach Curb & Apex at " + host + ". Is Curb & Apex running on your PC, with Tablet dash switched on?");
            }

            @Override
            public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse res) {
                if (!r.isForMainFrame()) return;
                mainError = true;
                lost("Curb & Apex at " + host + " answered " + res.getStatusCode() + ". Looking for it again…");
            }
        });
    }

    private String versionName() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return "1"; }
    }

    // ------------------------------------------------------------------ the connection panel
    private View buildPanel() {
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(BG);
        scroll.setFillViewport(true);
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setGravity(Gravity.CENTER_HORIZONTAL);
        int pad = dp(28);
        col.setPadding(pad, pad, pad, pad);
        scroll.addView(col, new ScrollView.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        col.addView(box, new LinearLayout.LayoutParams(Math.min(dp(560), getResources().getDisplayMetrics().widthPixels - 2 * pad), ViewGroup.LayoutParams.WRAP_CONTENT));

        TextView title = text("Curb & Apex dash", 28, ACCENT);
        title.setTypeface(Typeface.create("sans-serif-condensed", Typeface.BOLD_ITALIC));
        box.addView(title);
        status = text("", 18, TEXT);
        status.setPadding(0, dp(10), 0, dp(14));
        box.addView(status);

        backToDash = button("Back to the dash", true);
        backToDash.setOnClickListener(v -> hidePanel());
        box.addView(backToDash, rowParams());

        foundList = new LinearLayout(this);
        foundList.setOrientation(LinearLayout.VERTICAL);
        box.addView(foundList);

        TextView hint = text("Or type the address Curb & Apex shows under Tablet dash:", 15, MUTED);
        hint.setPadding(0, dp(16), 0, dp(6));
        box.addView(hint);
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        addr = new EditText(this);
        addr.setHint("192.168.1.20:8090");
        addr.setSingleLine(true);
        addr.setTextColor(TEXT);
        addr.setHintTextColor(MUTED);
        addr.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        addr.setImeOptions(EditorInfo.IME_ACTION_GO);
        addr.setOnEditorActionListener((v, id, ev) -> {
            if (id == EditorInfo.IME_ACTION_GO || (ev != null && ev.getKeyCode() == KeyEvent.KEYCODE_ENTER)) { connectTyped(); return true; }
            return false;
        });
        row.addView(addr, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        Button go = button("Connect", true);
        go.setOnClickListener(v -> connectTyped());
        LinearLayout.LayoutParams gp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        gp.leftMargin = dp(10);
        row.addView(go, gp);
        box.addView(row);

        TextView help = text("Curb & Apex must be running on your PC with Tablet dash switched on, and this tablet must be on the same Wi-Fi. "
                + "If Windows asked whether to allow Curb & Apex on networks, allow it on private networks.", 14, MUTED);
        help.setPadding(0, dp(18), 0, 0);
        box.addView(help);
        return scroll;
    }

    private void connectTyped() {
        String t = addr.getText().toString().trim().replaceFirst("(?i)^https?://", "").replaceAll("/+$", "");
        if (!t.isEmpty() && !t.contains(":")) t = t + ":" + DEFAULT_PORT;
        if (!HOST.matcher(t).matches()) { status.setText("That is not an address like 192.168.1.20:8090."); return; }
        remember(t);
        open(t, "");
    }

    private void showPanel(String message) {
        status.setText(message);
        backToDash.setVisibility(loaded ? View.VISIBLE : View.GONE);
        panel.setVisibility(View.VISIBLE);
    }

    private void hidePanel() {
        if (!loaded) return;
        panel.setVisibility(View.GONE);
        hideBars();
    }

    // ------------------------------------------------------------------ helpers
    @SuppressWarnings("deprecation")
    private void hideBars() {
        Window w = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            w.setDecorFitsSystemWindows(false);
            WindowInsetsController c = w.getInsetsController();
            if (c != null) {
                c.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            w.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
        }
    }

    private int dp(int v) { return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics())); }

    private TextView text(String s, int sp, int color) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        return t;
    }

    private Button button(String label, boolean primary) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        b.setTextColor(primary ? INK : TEXT);
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(12));
        bg.setColor(primary ? ACCENT : CELL);
        b.setBackground(bg);
        b.setPadding(dp(18), dp(12), dp(18), dp(12));
        b.setStateListAnimator(null);
        b.setShadowLayer(0, 0, 0, Color.TRANSPARENT);
        return b;
    }

    private LinearLayout.LayoutParams rowParams() {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.bottomMargin = dp(8);
        return p;
    }
}
