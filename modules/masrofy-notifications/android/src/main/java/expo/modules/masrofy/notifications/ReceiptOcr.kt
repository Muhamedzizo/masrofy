package expo.modules.masrofy.notifications

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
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
    try {
      if (!engine.init(dataDir.absolutePath, "ara+eng")) {
        throw IllegalStateException("Unable to initialize Arabic/English OCR")
      }
      engine.setPageSegMode(TessBaseAPI.PageSegMode.PSM_AUTO)
      engine.setImage(scaled)
      return engine.getUTF8Text().orEmpty()
    } finally {
      engine.recycle()
      scaled.recycle()
    }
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
