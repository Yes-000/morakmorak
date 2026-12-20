package com.morakmorak.overlay

import android.content.Context
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.LayerDrawable
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/**
 * 크림+라벤더 공용 테마. 색이 비슷해 구분이 안 가던 문제를
 * 명도차 + 테두리 + 그림자(elevation)로 푼다:
 * - 선택 칩·탭: 진한 라벤더 채움 + 흰 글씨 + 굵게 + 그림자
 * - 비선택 칩·탭: 옅은 크림 채움 + 테두리 + 진한 글씨 (투명도로 흐리지 않음)
 * - 카드: 배경보다 밝은 채움 + 테두리 + 그림자
 * - 버튼 위계: 핵심(진한 채움+그림자) > 보조(흰 채움+테두리) > 위험(붉은 테두리)
 */
internal object UiTheme {
    /**
     * 현재 다크 여부. MainActivity/OverlayService가 시작·구성 변경 때
     * [applyTheme]으로 맞춘다. 색상 상수는 이 값을 보고 라이트/다크를
     * 고르므로 호출 쪽은 그대로 둔다.
     */
    @Volatile
    var dark: Boolean = false
        private set

    /** 설정(밝게 기본/어둡게)으로 다크 여부를 정한다. */
    fun applyTheme(ctx: Context) {
        val systemDark =
            (ctx.resources.configuration.uiMode and
                android.content.res.Configuration.UI_MODE_NIGHT_MASK) ==
                android.content.res.Configuration.UI_MODE_NIGHT_YES
        dark = AccessibilityLogic.resolveDark(Prefs.themeMode(ctx), systemDark)
    }

    private fun pick(light: Int, darkColor: Int): Int = if (dark) darkColor else light

    // 배경·카드
    val BG: Int get() = pick(0xFFF3EDE3.toInt(), 0xFF201D27.toInt())
    val PANEL: Int get() = pick(0xFFFFFCF7.toInt(), 0xFF332E40.toInt())
    val CARD: Int get() = pick(0xFFFFFCF7.toInt(), 0xFF332E40.toInt())
    val CARD_LAVENDER: Int get() = pick(0xFFE3D9F0.toInt(), 0xFF4C3F6B.toInt())
    val CARD_CREAM: Int get() = pick(0xFFF1E7D8.toInt(), 0xFF423A55.toInt())
    val CARD_BORDER: Int get() = pick(0xFFD9C9B4.toInt(), 0xFF574D6E.toInt())
    val CARD_LAVENDER_BORDER: Int get() = pick(0xFFB7A6D4.toInt(), 0xFF776A96.toInt())

    // 칩·탭
    val SELECTED: Int get() = pick(0xFF5B4A6E.toInt(), 0xFFCDB6F0.toInt())
    val SELECTED_BORDER: Int get() = pick(0xFF42334F.toInt(), 0xFFDBC8F5.toInt())
    val SELECTED_TINT: Int get() = pick(0xFFD8CBEA.toInt(), 0xFF50426A.toInt())
    val UNSELECTED: Int get() = pick(0xFFF1EAE0.toInt(), 0xFF2C2836.toInt())
    val UNSELECTED_BORDER: Int get() = pick(0xFFCDBFA9.toInt(), 0xFF6D5F88.toInt())

    // 버튼
    val PRIMARY: Int get() = pick(0xFF5B4A6E.toInt(), 0xFFCDB6F0.toInt())
    val PRIMARY_BORDER: Int get() = pick(0xFF42334F.toInt(), 0xFFDBC8F5.toInt())
    val SOFT: Int get() = pick(0xFFE9E0F4.toInt(), 0xFF423A55.toInt())
    val SOFT_BORDER: Int get() = pick(0xFFB7A6D4.toInt(), 0xFF776A96.toInt())
    val SECONDARY: Int get() = pick(0xFFFFFCF7.toInt(), 0xFF332E40.toInt())
    val SECONDARY_BORDER: Int get() = pick(0xFFC4B49C.toInt(), 0xFF6D5F88.toInt())
    val DANGER_BG: Int get() = pick(0xFFF8E7E3.toInt(), 0xFF45302B.toInt())
    val DANGER_BORDER: Int get() = pick(0xFFD29A90.toInt(), 0xFF8A5A4E.toInt())
    val DANGER_TEXT: Int get() = pick(0xFFB3261E.toInt(), 0xFFF0B8AC.toInt())

    // 글자·입력
    val TEXT: Int get() = pick(0xFF2E2A24.toInt(), 0xFFF4EFE7.toInt())
    val MUTED: Int get() = pick(0xFF665C4F.toInt(), 0xFFC2B7A9.toInt())
    val ACCENT: Int get() = pick(0xFF5B4A6E.toInt(), 0xFFCDB6F0.toInt())
    val ON_SELECTED: Int get() = pick(0xFFFFFCF7.toInt(), 0xFF2B2139.toInt())
    val INPUT_BG: Int get() = pick(0xFFFFFCF7.toInt(), 0xFF2C2836.toInt())
    val INPUT_BORDER: Int get() = pick(0xFFC4B49C.toInt(), 0xFF6D5F88.toInt())

    // 스위치(꺼짐 썸·트랙): 밝은색 하드코딩이 어둡게에서 튀지 않게 테마로 고른다.
    val SWITCH_THUMB_OFF: Int get() = pick(0xFFB8A88F.toInt(), 0xFF8A7D9E.toInt())
    val SWITCH_TRACK_ON: Int get() = pick(0xFFC9B8E2.toInt(), 0xFF50426A.toInt())
    val SWITCH_TRACK_OFF: Int get() = pick(0xFFD8CBB8.toInt(), 0xFF423A55.toInt())

    /**
     * 액티비티 기본 테마: 밝게/어둡게 선택을 따른다. 매니페스트 테마가
     * 어두운 기본값이라, 색을 지정하지 않은 제목·본문이 밝은 배경에서
     * 흰 글자로 사라지던 문제를 막는다. onCreate 맨 앞에서 setTheme한다.
     */
    fun activityThemeRes(): Int =
        if (dark) android.R.style.Theme_Material_NoActionBar
        else android.R.style.Theme_Material_Light_NoActionBar

    /** 다이얼로그 테마: 앱 테마(밝게/어둡게)를 그대로 따른다. */
    fun dialogThemeRes(): Int =
        if (dark) android.R.style.Theme_Material_Dialog_Alert
        else android.R.style.Theme_Material_Light_Dialog_Alert

    /**
     * 글자 크기 배율을 뷰 트리 전체에 곱한다. TextView 기본 단위가
     * sp라 기기 글자 크기는 이미 반영되고, 이 배율은 그 위에 얹힌다.
     * 새로 만든 트리에 한 번만 부른다(재호출하면 겹쳐 커진다).
     */
    fun applyTextScale(root: View, scale: Float) {
        if (scale == 1f) return
        if (root is TextView) {
            root.setTextSize(
                android.util.TypedValue.COMPLEX_UNIT_PX,
                root.textSize * scale,
            )
        }
        if (root is ViewGroup) {
            for (i in 0 until root.childCount) applyTextScale(root.getChildAt(i), scale)
        }
    }

    /**
     * 클리핑 규칙(근본 수정): 모든 컨테이너가 clip을 유지한다.
     *
     * 이전 규칙은 "스크롤 뷰포트만 clip, 안쪽 컨테이너는 clip 해제"였는데,
     * elevation 있는 카드·칩은 하드웨어 렌더링에서 별도 레이어로 승격돼
     * clip 해제된 중간 컨테이너를 거치면 스크롤 뷰포트 경계까지 탈출한다.
     * 실제로 그룹 카드가 헤더 위로 삐져나오고 카드끼리 겹치는 재발이
     * 있었다(2026-12-20). 그래서:
     * - clipChildren/clipToPadding은 어디서도 풀지 않는다. 스크롤 내용은
     *   뷰포트 밖(헤더·탭바·패널 밖)에 절대 그려지지 않는다.
     * - 그림자는 elevation이 아니라 배경 drawable 안쪽에 그린다
     *   ([shadowBg]). 그림자가 뷰 경계 안에 있어 clip에 끊기지 않고,
     *   경계를 탈출할 수도 없다. 그림자와 클리핑이 양립한다.
     * elevation은 패널 루트·고정 헤더/탭바처럼 스크롤 밖 형제 영역의
     * 분리 표시에만 남긴다.
     */
    fun View.allowShadowOverflow() {
        if (this is ViewGroup) {
            fixShadowClip()
            for (i in 0 until childCount) getChildAt(i).allowShadowOverflow()
        }
    }

    /** 이 뷰 하나의 clip을 규칙대로 유지한다(재귀는 호출 쪽). */
    fun View.fixShadowClip() {
        if (this is ViewGroup) {
            clipChildren = true
            clipToPadding = true
        }
    }

    fun Context.dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()
    fun Context.dpf(v: Float): Float = v * resources.displayMetrics.density

    /** 둥근 배경 + 테두리. strokeDp 0이면 테두리 없음. */
    fun Context.roundBg(
        fill: Int,
        stroke: Int,
        radiusDp: Int,
        strokeDp: Int = 1,
    ): GradientDrawable = GradientDrawable().apply {
        cornerRadius = dp(radiusDp).toFloat()
        setColor(fill)
        if (strokeDp > 0) setStroke(dp(strokeDp), stroke)
    }

    fun Context.pillBg(fill: Int, stroke: Int, strokeDp: Int = 1): GradientDrawable =
        roundBg(fill, stroke, 999, strokeDp)

    /**
     * 경계 안쪽 그림자 배경. 아래쪽에 [shadowDp]만큼 그림자 층을 깔고
     * 본체 층을 그만큼 위로 인셋한다. elevation과 달리 뷰 경계를
     * 넘지 않으므로 스크롤 clip에 끊기지도, 탈출하지도 않는다.
     */
    fun Context.shadowBg(
        fill: Int,
        stroke: Int,
        radiusDp: Int,
        strokeDp: Int = 1,
        shadowDp: Int = 3,
    ): LayerDrawable {
        val shadow = GradientDrawable().apply {
            cornerRadius = dp(radiusDp).toFloat()
            setColor(if (dark) 0x66000000 else 0x2E4A3B2A)
        }
        val main = roundBg(fill, stroke, radiusDp, strokeDp)
        return LayerDrawable(arrayOf(shadow, main)).apply {
            setLayerInset(0, dp(1), dp(shadowDp), dp(1), 0)
            setLayerInset(1, 0, 0, 0, dp(shadowDp))
        }
    }

    fun Context.pillShadowBg(
        fill: Int,
        stroke: Int,
        strokeDp: Int = 1,
        shadowDp: Int = 3,
    ): LayerDrawable = shadowBg(fill, stroke, 999, strokeDp, shadowDp)

    /** 카드 배경: 채움에 맞는 테두리를 자동으로 고른다. */
    fun Context.cardBg(fill: Int = CARD, radiusDp: Int = 20): GradientDrawable {
        val stroke = when (fill) {
            CARD_LAVENDER, SOFT -> CARD_LAVENDER_BORDER
            else -> CARD_BORDER
        }
        return roundBg(fill, stroke, radiusDp, 1)
    }

    /** 카드에 배경+경계 안쪽 그림자를 함께 준다(elevation 사용 금지). */
    fun View.asCard(fill: Int = CARD, radiusDp: Int = 20, elevationDp: Float = 3f) {
        val stroke = when (fill) {
            CARD_LAVENDER, SOFT -> CARD_LAVENDER_BORDER
            else -> CARD_BORDER
        }
        background = with(UiTheme) {
            context.shadowBg(
                fill, stroke, radiusDp,
                shadowDp = elevationDp.toInt().coerceIn(1, 4),
            )
        }
        elevation = 0f
    }

    /**
     * 선택 칩 한 개를 칠한다. 선택은 진하게+그림자, 비선택은
     * 크림+테두리로 또렷이 가른다(투명도 흐리기 금지).
     */
    fun Button.paintChip(selected: Boolean, radiusDp: Int = 999) {
        background = with(UiTheme) {
            if (selected) {
                context.shadowBg(SELECTED, SELECTED_BORDER, radiusDp, 1, 3)
            } else {
                context.shadowBg(UNSELECTED, UNSELECTED_BORDER, radiusDp, 1, 2)
            }
        }
        setTextColor(if (selected) ON_SELECTED else TEXT)
        setTypeface(
            typeface,
            if (selected) android.graphics.Typeface.BOLD
            else android.graphics.Typeface.NORMAL,
        )
        elevation = 0f
        alpha = 1f
    }

    /** 핵심/보조/위험 버튼 배경+그림자. 크기·패딩은 호출 쪽 규칙을 따른다. */
    fun Button.paintAction(primary: Boolean = false, danger: Boolean = false) {
        background = with(UiTheme) {
            when {
                primary -> context.pillShadowBg(PRIMARY, PRIMARY_BORDER, shadowDp = 3)
                danger -> context.pillShadowBg(DANGER_BG, DANGER_BORDER, shadowDp = 2)
                else -> context.pillShadowBg(SECONDARY, SECONDARY_BORDER, shadowDp = 2)
            }
        }
        setTextColor(
            when {
                primary -> ON_SELECTED
                danger -> DANGER_TEXT
                else -> ACCENT
            },
        )
        if (primary) setTypeface(typeface, android.graphics.Typeface.BOLD)
        elevation = 0f
    }

    /** 그룹 멤버 한 줄: 픽셀 캐릭터 + 닉네임(나/방장 표시) + 상태. */
    fun Context.memberRow(
        member: GroupMember,
        myId: String,
        showOwner: Boolean = true,
    ): LinearLayout {
        val isMe = member.id == myId
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = android.view.Gravity.CENTER_VERTICAL
            setPadding(dp(8), dp(6), dp(8), dp(6))
            // 내 줄은 진한 라벤더 틴트+테두리로 한눈에 구분한다.
            background = if (isMe) {
                shadowBg(SELECTED_TINT, CARD_LAVENDER_BORDER, 14, 1, 2)
            } else {
                shadowBg(PANEL, CARD_BORDER, 14, 1, 2)
            }
            elevation = 0f
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(0, dp(4), 0, dp(4)) }
            contentDescription =
                "${member.name}${if (isMe) " (나)" else ""} " +
                    GroupLogic.presenceLabel(member.presence)
        }
        val mini = CharacterView(this).apply {
            bare = true
            pixel = 2
            variant = member.characterVariant
            bodyColor = member.characterColor
            customArt = member.customCharacter?.art
            pose = when (member.presence) {
                PresenceJudge.AWAY -> Pose.DOZE
                PresenceJudge.OFFLINE -> Pose.SLEEP
                else -> Pose.IDLE
            }
        }
        // 캐릭터 칸 너비를 고정해 닉네임 시작 위치를 맞춘다.
        val cellW = maxOf(mini.spriteWidth(), dp(36))
        val cell = LinearLayout(this).apply {
            gravity = android.view.Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(
                cellW, LinearLayout.LayoutParams.WRAP_CONTENT,
            )
        }
        cell.addView(
            mini,
            LinearLayout.LayoutParams(mini.spriteWidth(), mini.spriteHeight()),
        )
        row.addView(cell)
        val nameCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(10), 0, 0, 0)
            layoutParams = LinearLayout.LayoutParams(
                0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f,
            )
        }
        nameCol.addView(TextView(this).apply {
            val ownerMark =
                if (showOwner && member.role == "owner") " (방장)" else ""
            val meMark = if (isMe) " (나)" else ""
            text = "${member.name}$ownerMark$meMark"
            textSize = 14f
            setTypeface(
                typeface,
                if (isMe) android.graphics.Typeface.BOLD
                else android.graphics.Typeface.NORMAL,
            )
            setTextColor(TEXT)
            setSingleLine(false)
            ellipsize = null
        })
        nameCol.addView(TextView(this).apply {
            text = GroupLogic.presenceLabel(member.presence)
            textSize = 12f
            setTextColor(MUTED)
            setSingleLine(false)
            ellipsize = null
        })
        row.addView(nameCol)
        return row
    }
}
