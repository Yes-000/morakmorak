package com.morakmorak.overlay

/**
 * 자체 제작(도트 에디터) 캐릭터 데이터와 순수 규칙.
 *
 * 서버 계약(worker.js parseCustomCharacter와 동일):
 * - name 1~20자, size는 14|28|56 중 하나(정사각 격자)
 * - palette는 #RRGGBB 색 최대 36개. 여기서는 ARGB 정수로 들고 있다가
 *   전송할 때만 hex 문자열로 바꾼다.
 * - pixels는 길이 size*size 문자열. '.'은 투명, 그 외 문자는
 *   [CustomCharacterLogic.ALPHABET] 인덱스로 팔레트 색을 가리킨다.
 * - 색칠된 픽셀이 1개 이상 있어야 등록할 수 있다.
 *
 * 개인 사용(내 복사본 저장·적용)은 심사·내용 제한이 없고,
 * 공유판 등록만 심사 대기(pending_review) 후 승인돼야 공개된다.
 */
data class CustomCharacterArt(
    val name: String,
    val size: Int,
    /** ARGB 색 목록. pixels의 인덱스 문자가 이 목록을 가리킨다. */
    val palette: List<Int>,
    val pixels: String,
) {
    /** 색칠된(투명이 아닌) 픽셀 수. */
    val coloredCount: Int get() = pixels.count { it != '.' }

    /** 서버에 보낼 수 있는 형태인지. */
    fun isValid(): Boolean =
        CustomCharacterLogic.isValid(name, size, palette.size, pixels)
}

/** 적용 중인 커스텀 캐릭터. source는 "shared"(공유판) 또는 "mine"(내 복사본). */
data class AppliedCustomCharacter(
    val source: String,
    val id: String,
    val art: CustomCharacterArt,
)

/** 공유판 캐릭터 한 개. status·moderationNote는 본인 것만 내려온다. */
data class SharedCharacter(
    val id: String,
    val art: CustomCharacterArt,
    val authorId: String,
    val authorName: String,
    val mine: Boolean,
    val likeCount: Int,
    val favoriteCount: Int,
    /** 다른 사용자가 적용/복사해 간 횟수(사용자당 1회). 랭킹 동점 기준. */
    val shareCount: Int = 0,
    val liked: Boolean,
    val favorited: Boolean,
    /** 좋아요 랭킹 1~10위면 그 순위, 아니면 null. */
    val rank: Int?,
    /** 본인 캐릭터일 때만: pending_review|visible|rejected|hidden. */
    val status: String?,
    val moderationNote: String?,
    val openReportCount: Int,
    val createdAtMs: Long,
)

/** 내 복사본 캐릭터 한 개. 공유 캐릭터를 수정한 결과는 여기로만 저장된다. */
data class MyCustomCharacter(
    val id: String,
    val art: CustomCharacterArt,
    val sourceSharedCharacterId: String?,
    val applied: Boolean,
    val updatedAtMs: Long,
)

object CustomCharacterLogic {
    /** 고를 수 있는 도트 크기(한 변 칸 수). */
    val SIZES: List<Int> = listOf(14, 28, 56)

    /** 팔레트 색 최대 개수. */
    const val MAX_PALETTE: Int = 36

    /** 이름 최대 길이(서버 validName과 동일). */
    const val MAX_NAME_LENGTH: Int = 20

    /** 픽셀 인덱스 문자표. 0~9 다음 a~z, 총 36개. */
    const val ALPHABET: String = "0123456789abcdefghijklmnopqrstuvwxyz"

    /** 인덱스 -> 픽셀 문자. 범위 밖이면 null. */
    fun charForIndex(index: Int): Char? = ALPHABET.getOrNull(index)

    /** 픽셀 문자 -> 팔레트 인덱스. '.'이거나 모르는 문자면 -1. */
    fun indexOfChar(ch: Char): Int = ALPHABET.indexOf(ch)

    /**
     * 서버 검증과 같은 규칙으로 검사한다.
     * 이름은 표시 안전 문자(꺾쇠·제어문자 금지)까지 본다.
     */
    fun isValid(name: String, size: Int, paletteSize: Int, pixels: String): Boolean {
        val trimmed = name.trim()
        if (trimmed.isEmpty() || trimmed.length > MAX_NAME_LENGTH) return false
        if (trimmed.any { it == '<' || it == '>' || it.code < 0x20 || it.code == 0x7f }) {
            return false
        }
        if (size !in SIZES) return false
        if (paletteSize < 1 || paletteSize > MAX_PALETTE) return false
        if (pixels.length != size * size) return false
        var colored = 0
        for (ch in pixels) {
            if (ch == '.') continue
            val idx = indexOfChar(ch)
            if (idx < 0 || idx >= paletteSize) return false
            colored++
        }
        return colored > 0
    }

    /** 빈 캔버스 픽셀 문자열(전부 투명). */
    fun blankPixels(size: Int): String = ".".repeat(size * size)

    /**
     * 도트 크기 변경: 최근접 이웃으로 다시 샘플링한다.
     * 14->28은 칸이 2x2로 복제되고, 56->28은 가운데 값을 집어
     * 얇은 선이 최대한 남게 한다.
     */
    fun resample(pixels: String, fromSize: Int, toSize: Int): String {
        if (fromSize == toSize) return pixels
        if (pixels.length != fromSize * fromSize || toSize !in SIZES) {
            return blankPixels(toSize)
        }
        val out = StringBuilder(toSize * toSize)
        for (y in 0 until toSize) {
            // 대상 칸 중심이 원본 격자에서 닿는 칸을 집는다.
            val srcY = ((y + 0.5) * fromSize / toSize).toInt().coerceIn(0, fromSize - 1)
            for (x in 0 until toSize) {
                val srcX = ((x + 0.5) * fromSize / toSize).toInt().coerceIn(0, fromSize - 1)
                out.append(pixels[srcY * fromSize + srcX])
            }
        }
        return out.toString()
    }

    /**
     * 안 쓰는 팔레트 색을 걷어내고 픽셀 인덱스를 다시 매긴다.
     * 저장·등록 직전에 불러 팔레트 36칸을 아낀다.
     * 전부 투명이면 팔레트 첫 색 하나만 남긴다(서버 최소 1개).
     */
    fun normalizePalette(
        palette: List<Int>,
        pixels: String,
    ): Pair<List<Int>, String> {
        val used = sortedSetOf<Int>()
        for (ch in pixels) {
            val idx = indexOfChar(ch)
            if (idx in palette.indices) used.add(idx)
        }
        if (used.isEmpty()) {
            return listOf(palette.firstOrNull() ?: 0xFF40322C.toInt()) to pixels
        }
        val remap = HashMap<Int, Int>()
        val newPalette = used.mapIndexed { newIndex, oldIndex ->
            remap[oldIndex] = newIndex
            palette[oldIndex]
        }
        val newPixels = buildString(pixels.length) {
            for (ch in pixels) {
                val idx = indexOfChar(ch)
                val mapped = remap[idx]
                append(if (mapped == null) '.' else ALPHABET[mapped])
            }
        }
        return newPalette to newPixels
    }

    /** ARGB 정수를 서버 색상 문자열("#RRGGBB")로. 알파는 버린다. */
    fun formatColorHex(argb: Int): String = "#%06X".format(argb and 0xFFFFFF)

    /** 서버 색상 문자열을 ARGB 정수로. 읽을 수 없으면 null. */
    fun parseColorHex(raw: String?): Int? {
        val hex = raw?.trim()?.removePrefix("#") ?: return null
        if (hex.length != 6) return null
        val value = hex.toLongOrNull(16) ?: return null
        return (0xFF000000L or value).toInt()
    }

    /** 공유 상태 라벨(본인 목록용). */
    fun statusLabel(status: String?): String = when (status) {
        "pending_review" -> "심사 대기 중"
        "visible" -> "공개 중"
        "rejected" -> "공개 거절됨"
        "hidden" -> "숨김 처리됨"
        else -> "상태 확인 중"
    }

    /** 에디터 기본 팔레트. UnM 기본 캐릭터 색을 중심으로 둔다. */
    val DEFAULT_PALETTE: List<Int> = listOf(
        0xFF40322C.toInt(), // 외곽선 갈색
        0xFFFFFDF8.toInt(), // 흰색
        0xFFFAB9BE.toInt(), // 연분홍
        0xFFF08C9B.toInt(), // 분홍
        0xFFE86A6A.toInt(), // 빨강
        0xFFF9C89B.toInt(), // 복숭아
        0xFFFCD878.toInt(), // 노랑
        0xFF96D09B.toInt(), // 연두
        0xFF5CA068.toInt(), // 초록
        0xFF9FD8C9.toInt(), // 민트
        0xFFAFD0EE.toInt(), // 하늘
        0xFF7AA5D4.toInt(), // 파랑
        0xFFCDBCE8.toInt(), // 연보라
        0xFFB79CE0.toInt(), // 보라
        0xFFD9B48F.toInt(), // 연갈색
        0xFF8C6950.toInt(), // 갈색
    )
}
