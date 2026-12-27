package io.github.jason24.piyun

import org.json.JSONException
import org.json.JSONObject
import kotlin.random.Random

/**
 * A computer, as the code on its setup page says: phoneCode() in PI-YUN's
 * packaging/phone-access/network.mjs. `text` is that without the login code.
 * `gate` is the computer's port for this app, and `pin` its key (Gate.kt).
 */
class Pairing private constructor(val text: String, val id: String, val name: String, val port: Int, val pin: String, login: String?, private val gate: Int, private val network: String) {
    /** The code's one-time login, gone once the computer has taken or refused it. */
    @Volatile var login = login
    val origin get() = "http://127.0.0.1:$port"

    /**
     * EasyTier's configuration, with the computer's gate at this phone's
     * 127.0.0.1:`forward`. The address in the network is one of 65,000, picked
     * here, which is faster than having EasyTier find a free one.
     */
    fun config(instance: String, forward: Int, address: String = "10.177.${Random.nextInt(170)}.${Random.nextInt(1, 255)}") =
        "instance_name = \"$instance\"\nipv4 = \"$address/16\"\n$network\n\n[[port_forward]]\nproto = \"tcp\"\nbind_addr = \"127.0.0.1:$forward\"\ndst_addr = \"$COMPUTER:$gate\"\n"

    companion object {
        fun parse(text: String): Pairing? = try {
            val code = JSONObject(text)
            fun JSONObject.match(key: String, pattern: String) = getString(key).also { require(Regex(pattern).matches(it)) { key } }
            fun JSONObject.port(key: String) = getInt(key).also { require(it in 1024..65535) { key } }
            require(code.getInt("piweb") == 2)
            val login = if (code.has("login")) code.match("login", "[\\w-]{22}") else null
            code.remove("login")
            val nodes = code.getJSONArray("nodes").let { list -> List(list.length(), list::getString) }
            require(nodes.isNotEmpty() && nodes.all { Regex("[a-z]+://[a-z0-9.:\\[\\]-]+").matches(it) }) { "nodes" }
            Pairing(code.toString(), code.match("id", "[0-9a-f]{12}"), code.match("name", ".{1,80}"), code.port("port"), code.match("pin", "[\\w-]{22}"), login,
                code.port("gate"), config(code.match("network", "[\\w-]{1,64}"), code.match("key", "[\\w-]{16,64}"), nodes))
        } catch (_: JSONException) { null } catch (_: IllegalArgumentException) { null }

        /** No network interface, and nothing open to others. */
        private fun config(network: String, key: String, nodes: List<String>) = """
            hostname = "phone"
            dhcp = false
            listeners = []
            tcp_whitelist = ["0"]
            udp_whitelist = ["0"]
            peer = [${nodes.joinToString { "{ uri = \"$it\" }" }}]

            [network_identity]
            network_name = "$network"
            network_secret = "$key"

            [flags]
            no_tun = true
        """.trimIndent()

        /** COMPUTER_ADDRESS in the same file. */
        private const val COMPUTER = "10.177.170.1"
        /** The same, as EasyTier reports it. */
        const val COMPUTER_NUMBER = 0x0AB1AA01L
    }
}

/** What a connection is waiting for: a node, word of the computer, its answer. */
enum class Step {
    NODE, COMPUTER, ANSWER;

    companion object {
        /** From what EasyTier says of one network. */
        fun of(info: JSONObject?): Step {
            val routes = info?.optJSONArray("routes")
            val known = routes != null && (0 until routes.length()).any { routes.getJSONObject(it).optJSONObject("ipv4_addr")?.optJSONObject("address")?.optLong("addr") == Pairing.COMPUTER_NUMBER }
            // Its connections, the ones to nodes included.
            return if (known) ANSWER else if (info != null && info.toString().contains("\"conn_id\"")) COMPUTER else NODE
        }
    }
}

/** A code scanned again replaces what the phone had of that computer, in its place. */
fun List<Pairing>.with(computer: Pairing) = if (any { it.id == computer.id }) map { if (it.id == computer.id) computer else it } else this + computer
