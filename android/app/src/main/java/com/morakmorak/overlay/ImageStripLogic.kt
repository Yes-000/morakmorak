package com.morakmorak.overlay

/**
 * 업로드 전 이미지 메타데이터 제거(순수 바이트 규칙).
 *
 * 사진에는 촬영 위치(GPS)·기기 정보·촬영 시각 같은 EXIF와
 * 설명·저작권 텍스트가 들어 있을 수 있어, 서버로 보내기 전에
 * 메타데이터 구간만 걷어낸다. 픽셀 데이터는 건드리지 않으므로
 * 화질 손실이 없다.
 *
 * - JPEG: APP1(EXIF/XMP)·APP12·APP13(Photoshop IRB)·COM 구간 제거.
 *   색 프로파일(APP2 ICC)은 개인 정보가 아니라 유지한다.
 * - PNG: eXIf·tEXt·iTXt·zTXt·tIME 청크 제거.
 * - WebP: EXIF·XMP 청크 제거 + VP8X 기능 플래그 정리.
 *
 * 방향(orientation)이 1이 아니면 메타데이터를 지우는 것만으로는
 * 사진이 눕는다. 그 경우 호출 쪽([ImageSanitizer])이 방향을
 * 픽셀에 적용해 다시 인코딩한다. 여기서는 방향 값만 읽어 준다.
 *
 * 형식이 깨졌으면 null을 돌려준다. 호출 쪽은 그때 재인코딩으로
 * 떨어지거나 업로드를 막아야 한다(원본을 그대로 보내지 않는다).
 */
object ImageStripLogic {

    /** 메타데이터를 걷어낸 바이트. 대상 형식이 아니거나 깨졌으면 null. */
    fun strip(bytes: ByteArray, mimeType: String?): ByteArray? =
        when (AttachmentLogic.normalizeMime(mimeType)) {
            "image/jpeg" -> stripJpeg(bytes)
            "image/png" -> stripPng(bytes)
            "image/webp" -> stripWebp(bytes)
            else -> null
        }

    /**
     * EXIF 방향(1~8). 없거나 읽을 수 없으면 1(정상 방향).
     * JPEG APP1, PNG eXIf, WebP EXIF 안의 TIFF를 읽는다.
     */
    fun orientation(bytes: ByteArray, mimeType: String?): Int {
        val tiff = when (AttachmentLogic.normalizeMime(mimeType)) {
            "image/jpeg" -> jpegExifTiff(bytes)
            "image/png" -> pngChunkData(bytes, "eXIf")
            "image/webp" -> webpChunkData(bytes, "EXIF")
            else -> null
        } ?: return 1
        return tiffOrientation(tiff)
    }

    // ---------- JPEG ----------

    private fun stripJpeg(bytes: ByteArray): ByteArray? {
        if (bytes.size < 4 || u8(bytes, 0) != 0xFF || u8(bytes, 1) != 0xD8) {
            return null
        }
        val out = java.io.ByteArrayOutputStream(bytes.size)
        out.write(bytes, 0, 2) // SOI
        var i = 2
        while (i < bytes.size) {
            // 마커는 0xFF로 시작하고 채움 0xFF가 이어질 수 있다.
            if (u8(bytes, i) != 0xFF) return null
            var j = i + 1
            while (j < bytes.size && u8(bytes, j) == 0xFF) j++
            if (j >= bytes.size) return null
            val marker = u8(bytes, j)
            when {
                // SOS: 이후는 압축 데이터라 끝까지 그대로 복사한다.
                marker == 0xDA -> {
                    out.write(bytes, i, bytes.size - i)
                    return out.toByteArray()
                }
                // 길이 없는 마커(RSTn·SOI·EOI·TEM)
                marker in 0xD0..0xD9 || marker == 0x01 -> {
                    out.write(bytes, i, j - i + 1)
                    i = j + 1
                    if (marker == 0xD9) return out.toByteArray()
                }
                else -> {
                    if (j + 2 >= bytes.size) return null
                    val len = (u8(bytes, j + 1) shl 8) or u8(bytes, j + 2)
                    if (len < 2 || j + 1 + len > bytes.size) return null
                    val drop = marker == 0xE1 || // APP1 EXIF/XMP
                        marker == 0xEC || // APP12
                        marker == 0xED || // APP13 Photoshop IRB
                        marker == 0xFE // COM 주석
                    if (!drop) out.write(bytes, i, j - i + 1 + len)
                    i = j + 1 + len
                }
            }
        }
        return null // SOS 없이 끝난 파일은 깨진 것으로 본다
    }

    /** JPEG APP1 "Exif\0\0" 뒤의 TIFF 바이트. 없으면 null. */
    private fun jpegExifTiff(bytes: ByteArray): ByteArray? {
        if (bytes.size < 4 || u8(bytes, 0) != 0xFF || u8(bytes, 1) != 0xD8) {
            return null
        }
        var i = 2
        while (i + 3 < bytes.size) {
            if (u8(bytes, i) != 0xFF) return null
            val marker = u8(bytes, i + 1)
            if (marker == 0xDA) return null // SOS 이후에는 없다
            if (marker in 0xD0..0xD9 || marker == 0x01) {
                i += 2
                continue
            }
            val len = (u8(bytes, i + 2) shl 8) or u8(bytes, i + 3)
            if (len < 2 || i + 2 + len > bytes.size) return null
            if (marker == 0xE1 && len >= 8 &&
                ascii(bytes, i + 4, 4) == "Exif"
            ) {
                return bytes.copyOfRange(i + 10, i + 2 + len)
            }
            i += 2 + len
        }
        return null
    }

    // ---------- PNG ----------

    private val pngSignature = byteArrayOf(
        0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
    )

    private fun stripPng(bytes: ByteArray): ByteArray? {
        if (!startsWith(bytes, pngSignature)) return null
        val drop = setOf("eXIf", "tEXt", "iTXt", "zTXt", "tIME")
        val out = java.io.ByteArrayOutputStream(bytes.size)
        out.write(bytes, 0, 8)
        var i = 8
        var sawIend = false
        while (i + 8 <= bytes.size) {
            val len = u32be(bytes, i)
            if (len < 0 || i + 12L + len > bytes.size) return null
            val type = ascii(bytes, i + 4, 4)
            val chunkLen = 12 + len.toInt()
            if (type !in drop) out.write(bytes, i, chunkLen)
            i += chunkLen
            if (type == "IEND") {
                sawIend = true
                break
            }
        }
        return if (sawIend) out.toByteArray() else null
    }

    private fun pngChunkData(bytes: ByteArray, wanted: String): ByteArray? {
        if (!startsWith(bytes, pngSignature)) return null
        var i = 8
        while (i + 8 <= bytes.size) {
            val len = u32be(bytes, i)
            if (len < 0 || i + 12L + len > bytes.size) return null
            val type = ascii(bytes, i + 4, 4)
            if (type == wanted) {
                return bytes.copyOfRange(i + 8, i + 8 + len.toInt())
            }
            if (type == "IEND") return null
            i += 12 + len.toInt()
        }
        return null
    }

    // ---------- WebP ----------

    private fun stripWebp(bytes: ByteArray): ByteArray? {
        if (bytes.size < 12 || ascii(bytes, 0, 4) != "RIFF" ||
            ascii(bytes, 8, 4) != "WEBP"
        ) {
            return null
        }
        val body = java.io.ByteArrayOutputStream(bytes.size)
        var i = 12
        while (i + 8 <= bytes.size) {
            val type = ascii(bytes, i, 4)
            val len = u32le(bytes, i + 4)
            if (len < 0 || i + 8L + len > bytes.size) return null
            val padded = len.toInt() + (len.toInt() and 1)
            if (i + 8 + padded > bytes.size) return null
            if (type != "EXIF" && type != "XMP ") {
                val chunk = bytes.copyOfRange(i, i + 8 + padded)
                if (type == "VP8X" && len >= 1L) {
                    // VP8X 플래그: EXIF(0x08)·XMP(0x04) 비트를 끈다.
                    chunk[8] = (chunk[8].toInt() and 0x08.inv() and 0x04.inv())
                        .toByte()
                }
                body.write(chunk)
            }
            i += 8 + padded
        }
        if (i != bytes.size) return null
        val bodyBytes = body.toByteArray()
        val out = java.io.ByteArrayOutputStream(bodyBytes.size + 12)
        out.write("RIFF".toByteArray(Charsets.US_ASCII))
        val riffSize = 4 + bodyBytes.size
        out.write(riffSize and 0xFF)
        out.write((riffSize shr 8) and 0xFF)
        out.write((riffSize shr 16) and 0xFF)
        out.write((riffSize shr 24) and 0xFF)
        out.write("WEBP".toByteArray(Charsets.US_ASCII))
        out.write(bodyBytes)
        return out.toByteArray()
    }

    private fun webpChunkData(bytes: ByteArray, wanted: String): ByteArray? {
        if (bytes.size < 12 || ascii(bytes, 0, 4) != "RIFF" ||
            ascii(bytes, 8, 4) != "WEBP"
        ) {
            return null
        }
        var i = 12
        while (i + 8 <= bytes.size) {
            val type = ascii(bytes, i, 4)
            val len = u32le(bytes, i + 4)
            if (len < 0 || i + 8L + len > bytes.size) return null
            if (type == wanted) {
                return bytes.copyOfRange(i + 8, i + 8 + len.toInt())
            }
            i += 8 + len.toInt() + (len.toInt() and 1)
        }
        return null
    }

    // ---------- TIFF 방향 ----------

    /** TIFF IFD0의 Orientation(0x0112) 값. 못 읽으면 1. */
    private fun tiffOrientation(tiff: ByteArray): Int {
        if (tiff.size < 8) return 1
        val little = when (ascii(tiff, 0, 2)) {
            "II" -> true
            "MM" -> false
            else -> return 1
        }
        fun u16(off: Int): Int {
            if (off < 0 || off + 2 > tiff.size) return -1
            return if (little) {
                u8(tiff, off) or (u8(tiff, off + 1) shl 8)
            } else {
                (u8(tiff, off) shl 8) or u8(tiff, off + 1)
            }
        }
        fun u32(off: Int): Long {
            if (off < 0 || off + 4 > tiff.size) return -1
            return if (little) {
                u8(tiff, off).toLong() or
                    (u8(tiff, off + 1).toLong() shl 8) or
                    (u8(tiff, off + 2).toLong() shl 16) or
                    (u8(tiff, off + 3).toLong() shl 24)
            } else {
                (u8(tiff, off).toLong() shl 24) or
                    (u8(tiff, off + 1).toLong() shl 16) or
                    (u8(tiff, off + 2).toLong() shl 8) or
                    u8(tiff, off + 3).toLong()
            }
        }
        if (u16(2) != 42) return 1
        val ifd0 = u32(4)
        if (ifd0 < 8 || ifd0 + 2 > tiff.size) return 1
        val count = u16(ifd0.toInt())
        if (count < 0 || count > 512) return 1
        for (n in 0 until count) {
            val entry = ifd0.toInt() + 2 + n * 12
            if (entry + 12 > tiff.size) return 1
            if (u16(entry) == 0x0112) {
                // SHORT 1개면 값 칸 앞 2바이트에 들어 있다.
                val value = u16(entry + 8)
                return if (value in 1..8) value else 1
            }
        }
        return 1
    }

    // ---------- 바이트 헬퍼 ----------

    private fun u8(bytes: ByteArray, i: Int): Int = bytes[i].toInt() and 0xFF

    private fun ascii(bytes: ByteArray, off: Int, len: Int): String {
        if (off < 0 || off + len > bytes.size) return ""
        return String(bytes, off, len, Charsets.US_ASCII)
    }

    private fun startsWith(bytes: ByteArray, prefix: ByteArray): Boolean =
        bytes.size >= prefix.size &&
            prefix.indices.all { bytes[it] == prefix[it] }

    private fun u32be(bytes: ByteArray, off: Int): Long =
        (u8(bytes, off).toLong() shl 24) or
            (u8(bytes, off + 1).toLong() shl 16) or
            (u8(bytes, off + 2).toLong() shl 8) or
            u8(bytes, off + 3).toLong()

    private fun u32le(bytes: ByteArray, off: Int): Long =
        u8(bytes, off).toLong() or
            (u8(bytes, off + 1).toLong() shl 8) or
            (u8(bytes, off + 2).toLong() shl 16) or
            (u8(bytes, off + 3).toLong() shl 24)
}
