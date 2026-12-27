package io.github.jason24.piyun

import android.Manifest
import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.ContentValues
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Outline
import android.graphics.Rect
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.InsetDrawable
import android.graphics.drawable.RippleDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.MediaStore
import android.provider.Settings
import android.text.TextUtils
import android.util.Log
import android.view.Gravity
import android.view.PixelCopy
import android.view.View
import android.view.ViewOutlineProvider
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.accessibility.AccessibilityNodeInfo
import android.view.animation.PathInterpolator
import android.webkit.MimeTypeMap
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.animation.doOnEnd
import androidx.core.graphics.ColorUtils
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.doOnLayout
import androidx.lifecycle.Lifecycle
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

class MainActivity : ComponentActivity() {
    private lateinit var root: FrameLayout
    /** The app's one screen, the list of computers, over the page. */
    private var screen: View? = null
    /** What the list says of the current computer. */
    private enum class State { IDLE, CONNECTING, NO_NODE, NO_COMPUTER, STRANGER }
    private var state = State.IDLE
    private var step = Step.NODE
    /** What the current computer's card says while it connects. */
    private var progress: TextView? = null
    /** Where the current computer's page is in the list. */
    private var place: View? = null
    private var motion: ValueAnimator? = null
    /** The user is at the list by choice: nothing connects meanwhile. */
    private var listing = false
    private var web: WebView? = null
    private var pageFailed = false
    private var files: ValueCallback<Array<Uri>>? = null

    private val scanner = registerForActivityResult(ScanContract()) { result -> result.contents?.let(::pair) }
    private val picker = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val data = result.data
        val clip = data?.clipData
        val uris = when {
            result.resultCode != Activity.RESULT_OK || data == null -> null
            clip != null -> Array(clip.itemCount) { clip.getItemAt(it).uri }
            else -> data.data?.let { arrayOf(it) }
        }
        files?.onReceiveValue(uris)
        files = null
    }

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        root = FrameLayout(this)
        setContentView(root)
        // The page gets what the bars and the keyboard leave.
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val page = web
                when {
                    page != null && screen == null && page.canGoBack() -> page.goBack()
                    screen == null && page != null -> picture { whileStarted { if (web === page && screen == null) showComputers(closing = true) } }
                    else -> {
                        listing = false
                        moveTaskToBack(true)
                    }
                }
            }
        })
        // A saved state is an old start's, whose shortcut has been followed.
        if (state == null) {
            Computers.clean()
            follow(intent)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        follow(intent)
    }

    /** The shortcuts behind the app's icon. */
    private fun follow(intent: Intent) {
        when (intent.action) {
            COMPUTERS -> showComputers()
            OPEN -> Computers.all.find { it.id == intent.getStringExtra(COMPUTER) }?.let(::open)
        }
    }

    override fun onStart() {
        super.onStart()
        KeepService.stop(this)
        if (!listing) resume()
        Tunnel.onNetworkChange = { whileStarted { if (!listing) Computers.current?.let { connect(it, again = screen != null) } } }
    }

    override fun onPause() {
        super.onPause()
        picture()
    }

    override fun onStop() {
        super.onStop()
        // Android cannot freeze the app now: the page stays connected.
        val computer = Computers.current
        if (Computers.keep && web != null && !listing && computer != null && !isFinishing && KeepService.start(this, computer)) return Tunnel.keepOnly(computer)
        Tunnel.onNetworkChange = null
        root.removeCallbacks(watch)
        root.removeCallbacks(notice)
        Tunnel.cancel()
        // Android may end the process from here on; it writes cookies late by itself.
        Computers.current?.let { Computers.cookies(it).flush() }
    }

    private fun resume(opening: Boolean = false) {
        val computer = Computers.current ?: return showList(State.IDLE)
        if (web != null && !pageFailed) hideScreen(opening)
        connect(computer)
    }

    /** `again`: after a try that failed, so that a computer back on is found. */
    private fun connect(pairing: Pairing, fresh: Boolean = false, again: Boolean = false) {
        val since = SystemClock.elapsedRealtime()
        root.removeCallbacks(watch)
        reach(Step.NODE)
        // A page that is there stays in view, under a notice should it take longer.
        val overPage = web != null && !pageFailed && !fresh && screen == null
        if (overPage) root.postDelayed(notice, if (again) 0 else 1_500) else if (!again) showList(State.CONNECTING)
        Tunnel.connect(pairing, fresh, { now -> whileStarted { if (!listing && pairing.text == Computers.current?.text) reach(now) } }) { problem -> whileStarted {
            // Answered just as the user went elsewhere.
            if (listing || pairing.text != Computers.current?.text) return@whileStarted
            if (problem == null) {
                Log.i(TAG, "usable after ${SystemClock.elapsedRealtime() - since} ms")
                reach(Step.ANSWER)
                showPage(pairing)
                notice.done()
                KeepService.connected = true
                root.postDelayed(watch, watchMs)
            } else if (!started) {
                // Until the network changes or the user is back: trying on costs battery.
                KeepService.connected = false
            } else {
                if (!overPage) showList(State.valueOf(problem.name))
                connect(pairing, again = true)
            }
        } }
    }

    private fun reach(now: Step) {
        step = now
        progress?.setText(progressText)
        notice.update()
    }

    private val progressText get() = when (step) { Step.NODE -> R.string.step_node; Step.COMPUTER -> R.string.step_computer; Step.ANSWER -> R.string.step_page }

    private val started get() = lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)
    private val watchMs get() = if (started) WATCH_MS else 60_000L

    /** Also in the background, while the user has it stay connected there. */
    private fun whileStarted(action: () -> Unit) = runOnUiThread { if (started || KeepService.running) action() }

    /** Notices a computer that went away. */
    private val watch = object : Runnable {
        override fun run() {
            val pairing = Computers.current ?: return
            if (!started && !KeepService.running) return
            Tunnel.check(pairing) { alive -> whileStarted {
                if (alive) root.postDelayed(this, watchMs) else connect(pairing, again = true)
            } }
        }
    }

    /** The strip above the page that says it is cut off, how the way back is going, and that it is there again. */
    private inner class Notice : Runnable {
        private var view: LinearLayout? = null
        /** The page is there again, which the strip says for a moment. */
        private var over = false
        private val leave = Runnable {
            view?.let { strip -> strip.animate().alpha(0f).setDuration(200).withEndAction { root.removeView(strip) } }
            view = null
        }
        val shown get() = view != null

        override fun run() {
            if (screen != null || shown && !over) return
            hide()
            view = LinearLayout(this@MainActivity).apply {
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(14), dp(7), dp(16), dp(7))
                background = GradientDrawable().apply { cornerRadius = dp(16).toFloat(); setColor(getColor(R.color.accent)) }
                elevation = dp(4).toFloat()
                addView(ProgressBar(context).apply { indeterminateTintList = ColorStateList.valueOf(getColor(R.color.accent_contrast)) }, LinearLayout.LayoutParams(dp(14), dp(14)).apply { marginEnd = dp(8) })
                addView(label(text, 13f, R.color.accent_contrast).apply { accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE })
                alpha = 0f
                animate().alpha(1f).duration = 200
            }.also { root.addView(it, FrameLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT, Gravity.TOP or Gravity.CENTER_HORIZONTAL).apply { topMargin = dp(52) }) }
        }

        private val text get() = when (step) { Step.NODE -> R.string.reconnecting; Step.COMPUTER -> R.string.step_computer; Step.ANSWER -> R.string.step_answer }

        fun update() {
            if (!over) (view?.getChildAt(1) as TextView?)?.setText(text)
        }

        /** Says so only if it said before that the connection was lost. */
        fun done() {
            root.removeCallbacks(this)
            val strip = view ?: return
            if (over) return
            over = true
            strip.getChildAt(0).visibility = View.GONE
            (strip.getChildAt(1) as TextView).setText(R.string.reconnected)
            (strip.background as GradientDrawable).setColor(getColor(R.color.success))
            root.postDelayed(leave, 1_500)
        }

        fun hide() {
            root.removeCallbacks(this)
            root.removeCallbacks(leave)
            view?.let(root::removeView)
            view = null
            over = false
        }
    }
    private val notice = Notice()

    // MARK: Pairing

    private fun scan() = scanner.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE).setBeepEnabled(false)
        .setOrientationLocked(false).setCaptureActivity(ScanActivity::class.java).setPrompt(getString(R.string.scan_prompt)))

    private fun pair(text: String) {
        val pairing = Pairing.parse(text) ?: return Toast.makeText(this, R.string.bad_code, Toast.LENGTH_LONG).show()
        closePage()
        Computers.use(pairing)
        connect(pairing, fresh = true)
    }

    private fun open(computer: Pairing) {
        if (computer.id != Computers.current?.id) {
            closePage()
            Computers.use(computer)
        }
        listing = false
        resume(opening = true)
    }

    private fun closePage() {
        motion?.end()
        web?.let { root.removeView(it); it.destroy() }
        web = null
        pageFailed = false
    }

    // MARK: The app's own screen

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    /** The one list: every state is on the computer's card. `closing`: out of its page. */
    private fun showList(now: State, closing: Boolean = false) {
        motion?.end()
        place = null
        progress = null
        state = now
        val computers = Computers.all
        listing = now == State.IDLE && computers.isNotEmpty()
        notice.hide()
        val column = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        column.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            addView(ImageView(context).apply { setImageResource(R.drawable.logo) }, LinearLayout.LayoutParams(dp(52), dp(52)).apply { marginEnd = dp(14) })
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                addView(label(R.string.app_name, 22f, R.color.text).apply { typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL) })
                addView(label("app v${packageManager.getPackageInfo(packageName, 0).versionName}", 12f, R.color.muted).apply { typeface = Typeface.MONOSPACE })
            })
        })
        fun add(view: View, height: Int, top: Int) = column.addView(view, LinearLayout.LayoutParams(MATCH_PARENT, height).apply { topMargin = dp(top) })
        if (computers.isEmpty()) add(label(R.string.setup, 15f, R.color.text).apply { setLineSpacing(0f, 1.3f) }, WRAP_CONTENT, 22)
        val full = minOf(dp(360), resources.displayMetrics.widthPixels - dp(48))
        val half = (full - dp(16)) / 2
        for (pair in computers.chunked(2)) add(LinearLayout(this).apply {
            pair.forEachIndexed { index, computer ->
                val state = if (computer.id == Computers.current?.id) now else State.IDLE
                addView(card(computer, state, if (computers.size == 1) full else half), LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { marginStart = if (index == 0) 0 else dp(16) })
            }
        }, WRAP_CONTENT, if (pair[0] === computers[0]) 24 else 16)
        add(scanButton(), dp(48), 22)
        if (computers.isNotEmpty()) add(keepSwitch(), dp(48), 10)
        val scroll = ScrollView(this).apply {
            isFillViewport = true
            isClickable = true
            setBackgroundColor(getColor(R.color.bg))
            addView(FrameLayout(context).apply {
                setPadding(dp(24), dp(24), dp(24), dp(24))
                addView(column, FrameLayout.LayoutParams(full, WRAP_CONTENT, Gravity.CENTER))
            })
        }
        val scrolled = screen?.scrollY ?: 0
        screen?.let(root::removeView)
        screen = scroll
        // The page may have been typed in.
        WindowCompat.getInsetsController(window, root).hide(WindowInsetsCompat.Type.ime())
        web?.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        val page = web.takeIf { closing && ValueAnimator.areAnimatorsEnabled() }
        root.addView(scroll, if (page == null) -1 else 0, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        scroll.doOnLayout {
            scroll.scrollTo(0, scrolled)
            val card = place
            if (page == null || card == null || screen !== scroll) return@doOnLayout
            card.requestRectangleOnScreen(Rect(0, 0, card.width, card.height), true)
            morph(page, card, opening = false) { scroll.bringToFront() }
        }
        paintBars(getColor(R.color.bg))
    }

    private fun hideScreen(opening: Boolean = false) {
        // Gone already, perhaps still growing out of its card.
        val list = screen ?: return
        motion?.end()
        val page = web
        val card = place
        if (page != null && page.isLaidOut && card != null && opening && card.isLaidOut && ValueAnimator.areAnimatorsEnabled()) {
            page.bringToFront()
            morph(page, card, opening = true) { root.removeView(list) }
        } else root.removeView(list)
        screen = null
        place = null
        progress = null
        web?.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
        state = State.IDLE
        listing = false
    }

    private fun label(text: Int, size: Float, color: Int) = label(getString(text), size, color)

    private fun label(text: String, size: Float, color: Int) = TextView(this).apply {
        setText(text)
        textSize = size
        setTextColor(getColor(color))
    }

    private val ripple get() = ColorStateList.valueOf(ColorUtils.setAlphaComponent(getColor(R.color.text), 40))

    private fun box(color: Int) = GradientDrawable().apply { cornerRadius = dp(10).toFloat(); setColor(getColor(color)) }

    private fun View.button(action: () -> Unit) {
        accessibilityDelegate = object : View.AccessibilityDelegate() {
            override fun onInitializeAccessibilityNodeInfo(host: View, info: AccessibilityNodeInfo) {
                super.onInitializeAccessibilityNodeInfo(host, info)
                info.className = Button::class.java.name
            }
        }
        setOnClickListener { action() }
    }

    private fun scanButton() = LinearLayout(this).apply {
        gravity = Gravity.CENTER
        background = RippleDrawable(ColorStateList.valueOf(ColorUtils.setAlphaComponent(getColor(R.color.accent_contrast), 40)), box(R.color.accent), null)
        addView(ImageView(context).apply { setImageResource(R.drawable.ic_scan) }, LinearLayout.LayoutParams(dp(18), dp(18)).apply { marginEnd = dp(8) })
        addView(label(R.string.scan, 15f, R.color.accent_contrast).apply { typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL) })
        button(::scan)
    }

    private fun keepSwitch() = Switch(this).apply {
        setText(R.string.keep)
        textSize = 15f
        setTextColor(getColor(R.color.text))
        setPadding(dp(2), 0, dp(2), 0)
        isChecked = Computers.keep
        setOnCheckedChangeListener { _, on ->
            Computers.keep = on
            if (!on) return@setOnCheckedChangeListener
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) notifications.launch(Manifest.permission.POST_NOTIFICATIONS)
            else askForBattery()
        }
    }

    private val notifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) { askForBattery() }

    /** Saving battery, Android cuts off an app whose screen has been off for a while, unless the user lets this one be. */
    @SuppressLint("BatteryLife")
    private fun askForBattery() {
        if (getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(packageName)) return
        runCatching { startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName"))) }
    }

    override fun onConfigurationChanged(config: Configuration) {
        super.onConfigurationChanged(config)
        if (screen != null) showList(state) else web?.let(::matchPage)
    }

    /** By choice, so whatever was connecting stops. */
    private fun showComputers(closing: Boolean = false) {
        Tunnel.cancel()
        root.removeCallbacks(watch)
        showList(State.IDLE, closing)
    }

    /** The page as last seen, with the state over it and the name below. */
    private fun card(computer: Pairing, state: State, width: Int) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        val current = computer.id == Computers.current?.id
        // Its page is still there, behind the list.
        val open = current && state == State.IDLE && web != null && !pageFailed
        contentDescription = if (open) "${computer.name}, ${getString(R.string.current)}" else computer.name
        val height = width * 5 / 4
        val frame = FrameLayout(context).apply {
            background = box(R.color.panel)
            clipToOutline = true
            minimumHeight = height
            isDuplicateParentStateEnabled = true
            foreground = RippleDrawable(ripple, box(android.R.color.transparent).apply { setStroke(dp(if (open) 2 else 1), getColor(if (open) R.color.accent else R.color.hover)) }, box(R.color.text))
        }
        val picture = Pictures[computer.id]
        if (picture != null) frame.addView(ImageView(context).apply {
            setImageBitmap(picture)
            scaleType = ImageView.ScaleType.MATRIX
            imageMatrix = Matrix().apply { (width / picture.width.toFloat()).let { setScale(it, it) } }
        }, FrameLayout.LayoutParams(MATCH_PARENT, height))
        else if (state == State.IDLE) frame.addView(ImageView(context).apply { setImageResource(R.drawable.logo); alpha = 0.4f }, FrameLayout.LayoutParams(dp(52), dp(52), Gravity.CENTER))
        if (state != State.IDLE) frame.addView(LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(12), dp(12), dp(12), dp(12))
            // More, should a large font need it.
            minimumHeight = height
            setBackgroundColor(ColorUtils.setAlphaComponent(getColor(R.color.bg), 225))
            fun action(text: Int, run: () -> Unit) = addView(label(text, 14f, R.color.accent).apply {
                gravity = Gravity.CENTER
                typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                minWidth = dp(72)
                background = RippleDrawable(ripple, null, box(R.color.panel))
                button(run)
            }, LinearLayout.LayoutParams(WRAP_CONTENT, dp(48)))
            if (state == State.CONNECTING) {
                addView(ProgressBar(context).apply { indeterminateTintList = ColorStateList.valueOf(getColor(R.color.accent)) }, LinearLayout.LayoutParams(dp(24), dp(24)).apply { bottomMargin = dp(10) })
                addView(label(progressText, 13f, R.color.text).apply { gravity = Gravity.CENTER; accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE }.also { progress = it })
                action(R.string.stop) { showComputers() }
            } else {
                addView(label(when (state) { State.NO_NODE -> R.string.no_node; State.STRANGER -> R.string.stranger; else -> R.string.no_computer }, 13f, R.color.text).apply { gravity = Gravity.CENTER; setLineSpacing(0f, 1.2f) })
                action(R.string.retry) { connect(computer, fresh = true) }
            }
        }, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        if (state != State.CONNECTING) frame.addView(label("✕", 13f, R.color.text).apply {
            gravity = Gravity.CENTER
            contentDescription = getString(R.string.remove_name, computer.name)
            background = InsetDrawable(GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(getColor(R.color.bg)); setStroke(dp(1), getColor(R.color.hover)) }, dp(9))
            button { remove(computer) }
        }, FrameLayout.LayoutParams(dp(48), dp(48), Gravity.TOP or Gravity.END))
        addView(frame, LinearLayout.LayoutParams(width, WRAP_CONTENT))
        addView(label(computer.name, 14f, R.color.text).apply {
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            setPadding(dp(2), dp(8), dp(2), 0)
        }, LinearLayout.LayoutParams(width, WRAP_CONTENT))
        if (current) place = frame
        if (state != State.CONNECTING) button { open(computer) }
    }

    /** The page shrinks into its card, or grows out of it. */
    private fun morph(page: View, card: View, opening: Boolean, done: () -> Unit) {
        val box = Rect(0, 0, card.width, card.height)
        root.offsetDescendantRectToMyCoords(card, box)
        box.offset(-page.left, -page.top)
        val small = box.width() / page.width.toFloat()
        var edge = page.height
        var corner = 0f
        page.pivotX = 0f
        page.pivotY = 0f
        page.outlineProvider = object : ViewOutlineProvider() {
            override fun getOutline(view: View, outline: Outline) = outline.setRoundRect(0, 0, view.width, edge, corner)
        }
        page.clipToOutline = true
        fun at(size: Float) {
            val scale = small + (1 - small) * size
            page.scaleX = scale
            page.scaleY = scale
            page.translationX = box.left * (1 - size)
            page.translationY = box.top * (1 - size)
            edge = ((box.height() + (page.height - box.height()) * size) / scale).toInt().coerceAtMost(page.height)
            corner = dp(10) * (1 - size) / scale
            // A white page on white: the shadow is its edge.
            page.elevation = dp(12) * size
            page.invalidateOutline()
        }
        val (from, to) = if (opening) 0f to 1f else 1f to 0f
        at(from)
        motion = ValueAnimator.ofFloat(from, to).apply {
            duration = 280
            interpolator = PathInterpolator(0.2f, 0f, 0f, 1f)
            addUpdateListener { at(it.animatedValue as Float) }
            doOnEnd {
                motion = null
                at(1f)
                page.clipToOutline = false
                page.elevation = 0f
                done()
            }
            start()
        }
    }

    /** Keeps what the page shows for its card. */
    private fun picture(then: () -> Unit = {}) {
        val page = web
        val computer = Computers.current
        if (page == null || computer == null || screen != null || pageFailed || notice.shown || motion != null || page.width == 0) return then()
        val (x, y) = IntArray(2).also(page::getLocationInWindow)
        val width = minOf(page.width, dp(240))
        val bitmap = Bitmap.createBitmap(width, page.height * width / page.width, Bitmap.Config.RGB_565)
        runCatching {
            PixelCopy.request(window, Rect(x, y, x + page.width, y + page.height), bitmap, { result ->
                if (result == PixelCopy.SUCCESS && Computers.all.any { it.id == computer.id }) Pictures[computer.id] = bitmap
                then()
            }, Handler(Looper.getMainLooper()))
        }.onFailure { then() }
    }

    private fun remove(computer: Pairing) {
        AlertDialog.Builder(this).setTitle(getString(R.string.remove_name, computer.name)).setMessage(R.string.remove_text)
            .setNegativeButton(android.R.string.cancel, null)
            .setPositiveButton(R.string.remove) { _, _ ->
                val current = computer.id == Computers.current?.id
                Computers.remove(computer)
                if (current) {
                    closePage()
                    showComputers()
                } else showList(state)
                Tunnel.remove(computer)
            }.show()
    }

    /** The strips behind the system bars take the page's background. */
    private fun paintBars(color: Int) {
        root.setBackgroundColor(color)
        val light = ColorUtils.calculateLuminance(color) > 0.5
        WindowCompat.getInsetsController(window, root).run { isAppearanceLightStatusBars = light; isAppearanceLightNavigationBars = light }
    }

    // MARK: PI-YUN

    @SuppressLint("SetJavaScriptEnabled")
    private fun showPage(pairing: Pairing) {
        val page = web ?: WebView(this).also { view ->
            web = view
            Computers.setProfile(view, pairing)
            view.settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                mediaPlaybackRequiresUserGesture = false
                setSupportMultipleWindows(true)
                allowFileAccess = false
                allowContentAccess = true
            }
            WebView.setWebContentsDebuggingEnabled(applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0)
            view.webViewClient = Page(pairing)
            view.webChromeClient = Chrome(pairing)
            view.setDownloadListener { url, agent, disposition, _, _ -> download(pairing, url, agent, disposition) }
            view.setBackgroundColor(Color.TRANSPARENT)
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT))
                WebViewCompat.addDocumentStartJavaScript(view, NO_SERVICE_WORKER, setOf(pairing.origin))
            root.addView(view, 0, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            view.loadUrl(pairing.origin)
            return
        }
        if (pageFailed) {
            pageFailed = false
            page.reload()
            return
        }
        reveal(page)
    }

    private fun reveal(page: WebView) {
        hideScreen(opening = true)
        page.requestFocus()
        matchPage(page)
    }

    private fun matchPage(view: WebView) = view.evaluateJavascript("getComputedStyle(document.body).backgroundColor") { value ->
        val parts = Regex("\\d+").findAll(value ?: "").map { it.value.toInt() }.toList()
        if (parts.size == 3 && screen == null) paintBars(Color.rgb(parts[0], parts[1], parts[2]))
    }

    private fun openOutside(uri: Uri) {
        if (uri.scheme in listOf("http", "https", "mailto")) runCatching { startActivity(Intent(Intent.ACTION_VIEW, uri)) }
    }

    private inner class Page(private val pairing: Pairing) : WebViewClient() {
        /** PI-YUN here, everything else in the phone's browser. */
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (!request.isForMainFrame || request.url.toString().startsWith("${pairing.origin}/")) return false
            openOutside(request.url)
            return true
        }

        /** Until there is something to see, the connecting screen stays. */
        override fun onPageCommitVisible(view: WebView, url: String) {
            if (!pageFailed && screen != null && !listing) reveal(view)
        }

        override fun onPageFinished(view: WebView, url: String) {
            matchPage(view)
            view.postDelayed({ matchPage(view) }, 1_000)
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (!request.isForMainFrame) return
            pageFailed = true
            connect(pairing, fresh = true)
        }

        /** Android took the page's memory in the background: load it again. */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            root.removeView(view)
            view.destroy()
            web = null
            if (!isDestroyed) connect(pairing)
            return true
        }
    }

    private inner class Chrome(private val pairing: Pairing) : WebChromeClient() {
        /** window.open and target=_blank: PI-YUN's own links stay here, others go to the browser. */
        override fun onCreateWindow(view: WebView, dialog: Boolean, gesture: Boolean, result: android.os.Message): Boolean {
            val probe = WebView(view.context)
            Computers.setProfile(probe, pairing)
            probe.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(from: WebView, request: WebResourceRequest): Boolean {
                    if (request.url.toString().startsWith("${pairing.origin}/")) view.loadUrl(request.url.toString()) else openOutside(request.url)
                    from.post { from.destroy() }
                    return true
                }
            }
            (result.obj as WebView.WebViewTransport).webView = probe
            result.sendToTarget()
            return true
        }

        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            files?.onReceiveValue(null)
            files = callback
            val intent = params.createIntent().putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == FileChooserParams.MODE_OPEN_MULTIPLE)
            return runCatching { picker.launch(intent) }.onFailure { files = null }.isSuccess
        }
    }

    /** Fetched here: the system's download manager has no way into the tunnel's port and no sign-in cookie. */
    private fun download(pairing: Pairing, url: String, agent: String, disposition: String?) {
        if (!url.startsWith("${pairing.origin}/")) return Toast.makeText(this, R.string.save_failed, Toast.LENGTH_LONG).show()
        val cookie = Computers.cookies(pairing).getCookie(url)
        thread {
            val name = runCatching {
                val connection = URL(url).openConnection() as HttpURLConnection
                connection.instanceFollowRedirects = false
                connection.setRequestProperty("Cookie", cookie)
                connection.setRequestProperty("User-Agent", agent)
                check(connection.responseCode == 200)
                // URLUtil.guessFileName() would turn notes.md into notes.bin.
                val name = Regex("filename\\*=UTF-8''([^;]+)", RegexOption.IGNORE_CASE).find(disposition.orEmpty())?.let { Uri.decode(it.groupValues[1]) }
                    ?: Uri.parse(url).lastPathSegment ?: "download"
                val values = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                    put(MediaStore.MediaColumns.MIME_TYPE, MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.').lowercase()) ?: "application/octet-stream")
                    put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                }
                val target = checkNotNull(contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values))
                contentResolver.openOutputStream(target)!!.use { out -> connection.inputStream.use { it.copyTo(out) } }
                name
            }.onFailure { Log.w(TAG, "download", it) }.getOrNull()
            runOnUiThread { Toast.makeText(this, name?.let { getString(R.string.saved, it) } ?: getString(R.string.save_failed), Toast.LENGTH_LONG).show() }
        }
    }

    override fun onDestroy() {
        KeepService.stop(this)
        motion?.end()
        web?.destroy()
        super.onDestroy()
    }

    companion object {
        private const val WATCH_MS = 10_000L
        /**
         * PI-YUN's service worker fetches its page. In a profile of its own (Computers.kt), WebView
         * 159 at times leaves the session's cookie out of what a service worker fetches: the login page
         * came back after the right password. The app has no use for one, since it says itself when the
         * computer is away. One from before goes, and the page it brought loads again.
         */
        private const val NO_SERVICE_WORKER = """
            if (navigator.serviceWorker) {
                const workers = navigator.serviceWorker, fetched = !!workers.controller;
                ServiceWorkerContainer.prototype.register = () => new Promise(() => {});
                workers.getRegistrations().then((all) => Promise.all(all.map((one) => one.unregister()))).then((gone) => {
                    if (fetched && gone.includes(true) && window === top) location.reload();
                });
            }
        """
        const val COMPUTERS = "io.github.jason24.piyun.COMPUTERS"
        const val OPEN = "io.github.jason24.piyun.OPEN"
        const val COMPUTER = "computer"
    }
}
