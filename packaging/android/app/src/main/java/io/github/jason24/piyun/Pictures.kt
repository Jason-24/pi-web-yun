package io.github.jason24.piyun

import android.app.Application
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import java.io.File
import java.util.concurrent.Executors

/** Each computer's page as it was last seen, for its card. They stay on this phone and go with the computer. */
object Pictures {
    private lateinit var folder: File
    private val kept = HashMap<String, Bitmap>()
    private val writer = Executors.newSingleThreadExecutor()

    fun init(app: Application) {
        folder = File(app.cacheDir, "pages")
    }

    private fun file(id: String) = File(folder, "$id.jpg")

    operator fun get(id: String) = kept[id]
        ?: BitmapFactory.decodeFile(file(id).path, BitmapFactory.Options().apply { inPreferredConfig = Bitmap.Config.RGB_565 })?.also { kept[id] = it }

    operator fun set(id: String, picture: Bitmap) {
        kept[id] = picture
        writer.execute {
            folder.mkdirs()
            // A half-written one must not become the card.
            val part = File(folder, "$id.part")
            runCatching {
                part.outputStream().use { picture.compress(Bitmap.CompressFormat.JPEG, 85, it) }
                part.renameTo(file(id))
            }
        }
    }

    fun remove(id: String) {
        kept.remove(id)
        writer.execute { file(id).delete() }
    }
}
