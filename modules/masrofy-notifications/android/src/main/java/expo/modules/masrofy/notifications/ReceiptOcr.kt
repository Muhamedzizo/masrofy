package expo.modules.masrofy.notifications

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.net.Uri
import com.googlecode.tesseract.android.TessBaseAPI
import java.io.File
import java.io.FileOutputStream

internal object ReceiptOcr {
  fun recognize(context: Context, imageUri: String): String {
    val bitmap = context.contentResolver.openInputStream(Uri.parse(imageUri)).use { input ->
      requireNotNull(input) { "Unable to open receipt image" }
      BitmapFactory.decodeStream(input)
    } ?: throw IllegalArgumentException("Unsupported receipt image")

    val scaled = downscale(bitmap, 2200)
    if (scaled !== bitmap) bitmap.recycle()
    val dataDir = File(context.filesDir, "receipt-ocr")
    val tessdataDir = File(dataDir, "tessdata")
    if (!tessdataDir.exists() && !tessdataDir.mkdirs()) {
      scaled.recycle()
      throw IllegalStateException("Unable to prepare OCR data")
    }
    listOf("ara", "eng").forEach { language ->
      val target = File(tessdataDir, "$language.traineddata")
      if (!target.exists()) {
        context.assets.open("tessdata/$language.traineddata").use { source ->
          FileOutputStream(target).use { output -> source.copyTo(output) }
        }
      }
    }

    val engine = TessBaseAPI()
    var enhanced: Bitmap? = null
    try {
      if (!engine.init(dataDir.absolutePath, "ara+eng")) {
        throw IllegalStateException("Unable to initialize Arabic/English OCR")
      }
      val results = mutableListOf<String>()
      scan(engine, scaled, TessBaseAPI.PageSegMode.PSM_AUTO)?.let(results::add)

      val contrastBitmap = enhanceContrast(scaled)
      enhanced = contrastBitmap
      scan(engine, contrastBitmap, TessBaseAPI.PageSegMode.PSM_SPARSE_TEXT)?.let(results::add)

      // Short overlapping strips help OCR separate dense summary rows without fixing an exact template.
      val bandHeight = (contrastBitmap.height * 0.09f).toInt().coerceIn(1, contrastBitmap.height)
      val lastTop = contrastBitmap.height - bandHeight
      val step = (contrastBitmap.height * 0.06f).toInt().coerceAtLeast(1)
      val starts = mutableListOf<Int>()
      var nextTop = (contrastBitmap.height * 0.56f).toInt().coerceAtMost(lastTop)
      while (nextTop < lastTop) {
        starts.add(nextTop)
        nextTop += step
      }
      starts.add(lastTop)
      starts.forEach { top ->
        val height = minOf(bandHeight, contrastBitmap.height - top)
        val region = Bitmap.createBitmap(contrastBitmap, 0, top, contrastBitmap.width, height)
        try {
          scan(engine, region, TessBaseAPI.PageSegMode.PSM_SPARSE_TEXT)?.let(results::add)
        } finally {
          region.recycle()
        }
      }
      return results.map { it.trim() }.filter { it.isNotEmpty() }.distinct().joinToString("\n\n")
    } finally {
      engine.recycle()
      enhanced?.recycle()
      scaled.recycle()
    }
  }

  private fun scan(engine: TessBaseAPI, bitmap: Bitmap, mode: TessBaseAPI.PageSegMode): String? {
    engine.setPageSegMode(mode)
    engine.setImage(bitmap)
    return engine.getUTF8Text()?.takeIf(String::isNotBlank)
  }

  private fun enhanceContrast(source: Bitmap): Bitmap {
    val width = source.width
    val height = source.height
    val histogram = IntArray(256)
    val row = IntArray(width)
    for (y in 0 until height) {
      source.getPixels(row, 0, width, 0, y, width, 1)
      row.forEach { pixel ->
        val gray = (Color.red(pixel) * 299 + Color.green(pixel) * 587 + Color.blue(pixel) * 114) / 1000
        histogram[gray]++
      }
    }
    val lowTarget = (width.toLong() * height * 0.02).toLong()
    val highTarget = (width.toLong() * height * 0.98).toLong()
    var cumulative = 0L
    var low = 0
    var high = 255
    for (value in histogram.indices) {
      cumulative += histogram[value]
      if (cumulative >= lowTarget) {
        low = value
        break
      }
    }
    cumulative = 0L
    for (value in histogram.indices.reversed()) {
      cumulative += histogram[value]
      if (cumulative >= width.toLong() * height - highTarget) {
        high = value
        break
      }
    }
    if (high <= low) return source.copy(Bitmap.Config.ARGB_8888, false)

    val output = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    val outputRow = IntArray(width)
    val scale = 255f / (high - low)
    for (y in 0 until height) {
      source.getPixels(row, 0, width, 0, y, width, 1)
      for (x in 0 until width) {
        val pixel = row[x]
        val gray = (Color.red(pixel) * 299 + Color.green(pixel) * 587 + Color.blue(pixel) * 114) / 1000
        val adjusted = ((gray - low) * scale).toInt().coerceIn(0, 255)
        outputRow[x] = Color.rgb(adjusted, adjusted, adjusted)
      }
      output.setPixels(outputRow, 0, width, 0, y, width, 1)
    }
    return output
  }

  private fun downscale(source: Bitmap, maxSide: Int): Bitmap {
    val largest = maxOf(source.width, source.height)
    if (largest <= maxSide) return source
    val scale = maxSide.toFloat() / largest
    return Bitmap.createScaledBitmap(
      source,
      (source.width * scale).toInt().coerceAtLeast(1),
      (source.height * scale).toInt().coerceAtLeast(1),
      true,
    )
  }
}
