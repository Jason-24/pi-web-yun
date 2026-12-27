package io.github.jason24.piyun

import android.annotation.SuppressLint
import android.util.Log
import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.security.MessageDigest
import java.security.PublicKey
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.Base64
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import javax.net.ssl.X509TrustManager

/** What the code says of the computer's key: gatePin() in PI-YUN's packaging/phone-access/gate.mjs. */
fun pin(key: PublicKey): String =
    Base64.getUrlEncoder().withoutPadding().encodeToString(MessageDigest.getInstance("SHA-256").digest(key.encoded).copyOf(16))

/**
 * The way to one computer: TLS through EasyTier's forward at this phone's
 * 127.0.0.1:`forward`, and only to the one that has the key of the scanned
 * code. Any device with the network's key can take the computer's address,
 * and must not get the session or show a page of its own.
 */
class Line(private val forward: Int, private val pin: String) {
    /** Another device answered in the computer's place. */
    @Volatile var stranger = false
        private set

    @SuppressLint("CustomX509TrustManager")
    private val tls = SSLContext.getInstance("TLS").apply {
        init(null, arrayOf(object : X509TrustManager {
            override fun checkServerTrusted(chain: Array<X509Certificate>, type: String) {
                // The handshake proves that the other side has the key itself.
                if (pin(chain[0].publicKey) == pin) return
                stranger = true
                throw CertificateException("not the computer of the code")
            }
            override fun checkClientTrusted(chain: Array<X509Certificate>, type: String) = throw CertificateException()
            override fun getAcceptedIssuers() = emptyArray<X509Certificate>()
        }), null)
    }.socketFactory

    /** A connection to PI-YUN. `opened` gets the socket before the handshake, to close it early. */
    fun open(timeout: Int, opened: (Socket) -> Unit = {}): SSLSocket {
        // EasyTier takes the connection at once, also without a way to the computer.
        val plain = Socket(LOCAL, forward)
        try {
            opened(plain)
            plain.tcpNoDelay = true
            plain.soTimeout = timeout
            return (tls.createSocket(plain, "pi-web", forward, true) as SSLSocket).apply {
                sslParameters = sslParameters.apply { applicationProtocols = arrayOf("pi-web") }
                startHandshake()
            }
        } catch (error: IOException) {
            plain.close()
            throw error
        }
    }

    /** Whether PI-YUN, at `port` on the computer, answers. */
    fun answers(port: Int, timeout: Int) = try {
        open(timeout).use {
            it.outputStream.write("GET /login HTTP/1.1\r\nHost: 127.0.0.1:$port\r\nConnection: close\r\n\r\n".toByteArray())
            Regex("HTTP/1\\.1 [23]\\d\\d .*").matches(it.inputStream.bufferedReader().readLine().orEmpty())
        }
    } catch (_: IOException) { false }

    /** To the computer's own answers, not PI-YUN's: the sign-in. */
    fun connection(): HttpsURLConnection = (URL("https://127.0.0.1:$forward/").openConnection() as HttpsURLConnection).apply {
        sslSocketFactory = tls
        // The key says who it is; the name in the certificate says nothing.
        setHostnameVerifier { _, _ -> true }
    }
}

/**
 * PI-YUN at this phone's own 127.0.0.1:`port`. What arrives there goes on over
 * `line`. It stays for good, since a port cannot be opened again at once.
 */
class Gate(port: Int) {
    private val open: MutableSet<Socket> = ConcurrentHashMap.newKeySet()
    private val server = ServerSocket()

    /** Another one ends what the page has open over the old: it asks again at once. */
    @Volatile var line: Line? = null
        set(next) {
            if (next === field) return
            field = next
            close(*open.toTypedArray())
        }

    init {
        try {
            server.reuseAddress = true
            server.bind(InetSocketAddress(LOCAL, port), 50)
        } catch (error: IOException) {
            server.close()
            throw error
        }
        pool.execute {
            try {
                while (true) server.accept().let { page -> pool.execute { carry(page) } }
            } catch (error: IOException) { Log.e(TAG, "gate", error) }
        }
    }

    private fun carry(page: Socket) {
        var computer: Socket? = null
        val line = line ?: return close(page)
        try {
            open += page
            page.tcpNoDelay = true
            val secure = line.open(HANDSHAKE_MS) { computer = it; open += it }
            secure.soTimeout = 0
            open -= computer!!
            computer = secure
            open += secure
            if (line !== this.line) return
            pool.execute {
                copy(page, secure)
                close(page, secure)
            }
            copy(secure, page)
        } catch (error: IOException) {
            Log.d(TAG, "gate: ${error.message}")
        } finally {
            close(page, computer)
        }
    }

    private fun copy(from: Socket, to: Socket) {
        try {
            val buffer = ByteArray(16 * 1024)
            val (input, output) = from.getInputStream() to to.getOutputStream()
            while (true) {
                val size = input.read(buffer)
                if (size < 0) return
                output.write(buffer, 0, size)
            }
        } catch (_: IOException) { }  // Either end left.
    }

    private fun close(vararg sockets: Socket?) = sockets.filterNotNull().forEach {
        open -= it
        try { it.close() } catch (_: IOException) { }
    }

    private companion object {
        const val HANDSHAKE_MS = 10_000
    }
}

private val LOCAL: InetAddress = InetAddress.getByName("127.0.0.1")
val pool: ExecutorService = Executors.newCachedThreadPool()

fun freePort() = ServerSocket(0, 1, LOCAL).use { it.localPort }
