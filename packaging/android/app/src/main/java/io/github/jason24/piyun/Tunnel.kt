package io.github.jason24.piyun

import android.app.Application
import android.net.ConnectivityManager
import android.net.Network
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import com.easytier.jni.EasyTierJNI
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

const val TAG = "PI-YUN"

class App : Application() {
    override fun onCreate() {
        super.onCreate()
        Pictures.init(this)
        Computers.init(this)
        Tunnel.init(this)
    }
}

/** One EasyTier of its own, to one computer. */
private class Link(val pairing: Pairing) {
    private val name = "pi-yun-${count.incrementAndGet()}"
    val line: Line

    init {
        val forward = freePort()
        line = Line(forward, pairing.pin)
        EasyTierJNI.runNetworkInstance(pairing.config(name, forward))
    }

    /** EasyTier takes 3 s for this, which nobody waits for. */
    fun end() = pool.execute {
        try { EasyTierJNI.deleteNetworkInstance(name) } catch (error: RuntimeException) { Log.w(TAG, "$name did not end", error) }
    }

    /** How far it has come. */
    fun step() = try {
        Step.of(JSONObject(EasyTierJNI.collectNetworkInfos(16) ?: "{}").getJSONObject("map").optJSONObject(name))
    } catch (_: Exception) { Step.NODE }

    private companion object { val count = AtomicInteger() }
}

/**
 * EasyTier inside this process: no VPN, so other VPN apps stay connected. The
 * computers used last stay connected, so going back to one takes no time. It
 * runs while the process does; Android may freeze that in the background, so
 * coming back checks the connection and starts a new one next to it.
 */
object Tunnel {
    enum class Problem { NO_NODE, NO_COMPUTER, STRANGER }

    /** How many computers stay connected. */
    private const val KEPT = 3
    /** What an earlier connection gets to answer before a new one starts too. */
    private const val HEAD_START = 400L
    /** When a second new one starts: now and then the first gets nowhere. */
    private const val SECOND = 3_000L
    private const val PATIENCE = 30_000L

    private lateinit var app: Application
    private val worker = Executors.newSingleThreadExecutor()
    @Volatile private var network: Network? = null
    @Volatile private var stale = false
    /** The network changed: whoever shows the page connects again at once. */
    var onNetworkChange: (() -> Unit)? = null
    /** The worker's own; the one used last is the last. */
    private val links = mutableListOf<Link>()
    /** The one the page uses. */
    @Volatile private var active: Link? = null
    /** By port: computers can have the same. */
    private val gates = mutableMapOf<Int, Gate>()
    private val request = AtomicInteger()

    /** Profiles belong to the main thread. */
    private val main = Handler(Looper.getMainLooper())

    fun init(application: Application) {
        app = application
        // Wi-Fi to mobile data and back: the sockets of the old network are gone.
        app.getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(next: Network) {
                val changed = network != null && network != next
                network = next
                if (changed) {
                    stale = true
                    onNetworkChange?.invoke()
                }
            }
        })
    }

    /**
     * Calls back off the main thread, with null once PI-YUN answers. A later
     * call or `cancel()` takes over from this one, which then says nothing.
     * `reached` gets each step of a new connection, an earlier one should it fall back.
     */
    fun connect(pairing: Pairing, fresh: Boolean = false, reached: (Step) -> Unit = {}, done: (Problem?) -> Unit) {
        val mine = request.incrementAndGet()
        fun current() = mine == request.get()
        worker.execute {
            if (!current()) return@execute
            val start = SystemClock.elapsedRealtime()
            fun ms() = SystemClock.elapsedRealtime() - start
            if (stale) {
                stale = false
                end { true }
            }
            end { it.pairing.id == pairing.id && (fresh || it.pairing.text != pairing.text) }
            val old = links.find { it.pairing.id == pairing.id }

            // All of them try; the first that answers stays.
            val tries = mutableListOf<Link>()
            val answered = LinkedBlockingQueue<Link>()
            val over = AtomicBoolean()
            fun enter(link: Link) {
                tries += link
                pool.execute {
                    // A try made before the way there exists hangs, so the next does not wait for it.
                    while (!over.get() && current() && !link.line.stranger) {
                        pool.execute { if (link.line.answers(pairing.port, 5_000)) answered.put(link) }
                        Thread.sleep(if (ms() < 10_000) 400 else 1_000)
                    }
                }
            }
            old?.let(::enter)
            var next = if (old == null) 0 else HEAD_START
            var step = Step.NODE
            var look = 0L
            var winner: Link? = null
            var problem: Problem? = null
            while (winner == null && problem == null && current()) {
                val new = tries.filter { it !== old }
                if (new.isNotEmpty() && new.all { it.line.stranger }) problem = Problem.STRANGER
                else if (ms() >= PATIENCE) problem = if (tries.all { it.step() == Step.NODE }) Problem.NO_NODE else Problem.NO_COMPUTER
                else if (new.size < 2 && ms() >= next) {
                    next = ms() + SECOND
                    try {
                        enter(Link(pairing).also(links::add))
                    } catch (error: Exception) {
                        if (error !is RuntimeException && error !is IOException) throw error
                        Log.e(TAG, "the tunnel did not start", error)
                        problem = Problem.NO_NODE
                    }
                } else {
                    // Not the old one: it goes by what it knew before.
                    if (new.isNotEmpty() && ms() >= look) {
                        look = ms() + 200
                        val now = new.maxOf(Link::step)
                        if (now != step) {
                            step = now
                            Log.i(TAG, "$step after ${ms()} ms")
                            if (current()) reached(step)
                        }
                    }
                    winner = answered.poll(50, TimeUnit.MILLISECONDS)
                }
            }
            over.set(true)
            // Cancelled, the newest goes on connecting, for when the user comes back.
            val stays = winner ?: if (problem == null) tries.lastOrNull() else null
            if (winner != null) try {
                show(winner)
            } catch (error: IOException) {
                Log.e(TAG, "port ${pairing.port} is taken", error)
                problem = Problem.NO_NODE
            }
            end { it in tries && it !== stays }
            while (links.size > KEPT) end { it === links[0] }
            if (problem != null) {
                Log.w(TAG, "$problem after ${ms()} ms")
                // At once would look as if nothing was tried.
                while (ms() < 3_000 && current()) Thread.sleep(50)
            } else if (winner != null) {
                Log.i(TAG, "connected in ${ms()} ms, ${if (winner === old) "still" else "new ${tries.filter { it !== old }.indexOf(winner) + 1}"}; ${links.size} kept")
                pairing.login?.let { signIn(pairing, it, winner.line) }
            }
            if (current()) done(problem)
        }
    }

    /** The page's port leads to this one from now on. */
    private fun show(link: Link) {
        links.remove(link)
        links.add(link)
        val gate = gates.getOrPut(link.pairing.port) { Gate(link.pairing.port) }
        for (other in gates.values - gate) other.line = null
        gate.line = link.line
        active = link
    }

    private fun end(which: (Link) -> Boolean) {
        val ended = links.filter(which)
        links -= ended.toSet()
        ended.forEach(Link::end)
        if (active in ended) {
            active = null
            gates.values.forEach { it.line = null }
        }
    }

    /** Whether PI-YUN still answers; patient, since a busy or slow line is no lost one. */
    fun check(pairing: Pairing, done: (Boolean) -> Unit) {
        val mine = request.get()
        val link = active
        pool.execute {
            val alive = link != null && link.pairing.id == pairing.id && (link.line.answers(pairing.port, 5_000) || link.line.answers(pairing.port, 5_000))
            if (mine == request.get()) done(alive)
        }
    }

    fun cancel() { request.incrementAndGet() }

    /** Nothing of a computer that was removed stays connected. */
    fun remove(computer: Pairing) { worker.execute { end { it.pairing.id == computer.id } } }

    /** In the background one is enough. */
    fun keepOnly(computer: Pairing) { worker.execute { end { it.pairing.id != computer.id } } }

    fun stop() {
        cancel()
        worker.execute { end { true } }
    }

    /** Trades the code for a session. Without one the page asks for the password, so nothing here is fatal. */
    private fun signIn(pairing: Pairing, login: String, line: Line) {
        try {
            line.connection().run {
                connectTimeout = 8_000
                readTimeout = 8_000
                requestMethod = "POST"
                doOutput = true
                outputStream.use { it.write(JSONObject().put("code", login).toString().toByteArray()) }
                Log.i(TAG, "sign-in answered $responseCode")
                if (responseCode in listOf(200, 401)) pairing.login = null
                if (responseCode != 200) return
                val cookies = JSONObject(inputStream.bufferedReader().readText()).getJSONArray("cookies")
                main.post {
                    Computers.cookies(pairing).run {
                        for (index in 0 until cookies.length()) setCookie(pairing.origin, cookies.getString(index))
                        flush()
                    }
                }
            }
        } catch (error: Exception) {
            Log.w(TAG, "sign-in", error)
        }
    }
}
