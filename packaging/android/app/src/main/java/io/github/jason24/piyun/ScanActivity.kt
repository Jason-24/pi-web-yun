package io.github.jason24.piyun

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.util.AttributeSet
import androidx.core.view.WindowCompat
import com.journeyapps.barcodescanner.CaptureActivity
import com.journeyapps.barcodescanner.DecoratedBarcodeView
import com.journeyapps.barcodescanner.ViewfinderView

class ScanActivity : CaptureActivity() {
    override fun initializeContent(): DecoratedBarcodeView {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowCompat.getInsetsController(window, window.decorView).run { isAppearanceLightStatusBars = false; isAppearanceLightNavigationBars = false }
        setContentView(R.layout.scan)
        return findViewById(R.id.zxing_barcode_scanner)
    }
}

/** A rounded window in a shade, in place of the library's red line and dots. */
class ScanFrame(context: Context, attrs: AttributeSet) : ViewfinderView(context, attrs) {
    private val density = resources.displayMetrics.density
    private val shade = Paint().apply { color = Color.argb(150, 0, 0, 0) }
    private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; style = Paint.Style.STROKE; strokeWidth = 3 * density }

    override fun onDraw(canvas: Canvas) {
        refreshSizes()
        val frame = RectF(framingRect ?: return)
        val radius = 14 * density
        canvas.drawPath(Path().apply {
            fillType = Path.FillType.EVEN_ODD
            addRect(0f, 0f, width.toFloat(), height.toFloat(), Path.Direction.CW)
            addRoundRect(frame, radius, radius, Path.Direction.CW)
        }, shade)
        canvas.drawRoundRect(frame, radius, radius, line)
    }
}
