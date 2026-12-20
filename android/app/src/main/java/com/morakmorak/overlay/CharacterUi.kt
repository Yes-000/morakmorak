package com.morakmorak.overlay

import android.app.Activity
import android.graphics.drawable.GradientDrawable
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView

/**
 * 캐릭터 에디터·공유 화면 공용 스타일. 메인 화면과 같은 규칙이다:
 * 핵심 액션만 진한 보라 알약, 나머지는 옅은 칩·카드, 선 아이콘만 쓴다.
 * 구분은 [UiTheme]대로 명도차+테두리+그림자로 만든다.
 */
internal object CharacterUi {
    fun Activity.dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    fun Activity.pillBg(color: Int): GradientDrawable = GradientDrawable().apply {
        cornerRadius = dp(999).toFloat()
        setColor(color)
    }

    fun Activity.pillBg(color: Int, stroke: Int): GradientDrawable =
        with(UiTheme) { pillBg(color, stroke) }

    fun Activity.stylePrimary(btn: Button): Button = btn.apply {
        background = with(UiTheme) { pillShadowBg(UiTheme.PRIMARY, UiTheme.PRIMARY_BORDER, shadowDp = 3) }
        setTextColor(UiTheme.ON_SELECTED)
        setTypeface(typeface, android.graphics.Typeface.BOLD)
        isAllCaps = false
        stateListAnimator = null
        elevation = 0f
        minHeight = dp(36)
        minimumHeight = dp(36)
        textSize = 14f
        minWidth = 0
        minimumWidth = 0
        setSingleLine(false)
        ellipsize = null
        includeFontPadding = false
        setPadding(dp(16), dp(4), dp(16), dp(4))
    }

    fun Activity.styleSoft(btn: Button): Button = btn.apply {
        background = with(UiTheme) { pillShadowBg(UiTheme.SOFT, UiTheme.SOFT_BORDER, shadowDp = 2) }
        setTextColor(UiTheme.ACCENT)
        isAllCaps = false
        stateListAnimator = null
        elevation = 0f
        minHeight = dp(36)
        minimumHeight = dp(36)
        textSize = 13.5f
        minWidth = 0
        minimumWidth = 0
        setSingleLine(false)
        ellipsize = null
        includeFontPadding = false
        setPadding(dp(16), dp(4), dp(16), dp(4))
    }

    fun Activity.styleChip(btn: Button, selected: Boolean): Button = btn.apply {
        background = with(UiTheme) {
            if (selected) {
                pillShadowBg(UiTheme.SELECTED, UiTheme.SELECTED_BORDER, shadowDp = 3)
            } else {
                pillShadowBg(UiTheme.UNSELECTED, UiTheme.UNSELECTED_BORDER, shadowDp = 2)
            }
        }
        setTextColor(
            if (selected) UiTheme.ON_SELECTED else UiTheme.TEXT,
        )
        setTypeface(
            typeface,
            if (selected) android.graphics.Typeface.BOLD
            else android.graphics.Typeface.NORMAL,
        )
        isAllCaps = false
        stateListAnimator = null
        elevation = 0f
        minHeight = dp(36)
        minimumHeight = dp(36)
        minWidth = 0
        minimumWidth = 0
        setSingleLine(false)
        ellipsize = null
        includeFontPadding = false
        textSize = 13f
        setPadding(dp(14), dp(3), dp(14), dp(3))
    }

    fun Activity.styleInput(edit: EditText): EditText = edit.apply {
        background = with(UiTheme) {
            shadowBg(UiTheme.INPUT_BG, UiTheme.INPUT_BORDER, 14, 1, 2)
        }
        elevation = 0f
        setPadding(dp(12), dp(7), dp(12), dp(7))
        minHeight = dp(36)
        textSize = 14f
        setHintTextColor(0xFFA79C8F.toInt())
        if (layoutParams == null) {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(0, dp(4), 0, dp(4)) }
            // 입력칸 자체 높이는 글씨+패딩만큼만 둔다.
        }
    }

    /** 둥근 카드: 배경과 구분되게 테두리+그림자를 준다. */
    fun Activity.cardBox(fill: Int = UiTheme.CARD): LinearLayout =
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(10), dp(12), dp(10))
            with(UiTheme) { asCard(fill) }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(0, 0, 0, dp(8)) }
        }

    fun Activity.mutedText(text: String, size: Float = 13f): TextView =
        TextView(this).apply {
            this.text = text
            textSize = size
            setTextColor(0xFF6F675E.toInt())
            // 긴 안내·부제는 말줄임 없이 줄바꿈한다.
            setSingleLine(false)
            ellipsize = null
            breakStrategy = android.text.Layout.BREAK_STRATEGY_SIMPLE
        }

    fun Activity.titleText(text: String, size: Float = 20f): TextView =
        TextView(this).apply {
            this.text = text
            textSize = size
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(0xFF33302B.toInt())
        }

    /** 커스텀 캐릭터 미리보기(몸통만). [pixel]은 프리셋 기준 칸 크기다. */
    fun Activity.customPreview(
        art: CustomCharacterArt,
        pixel: Int = 3,
    ): CharacterView = CharacterView(this).apply {
        bare = true
        this.pixel = pixel
        customArt = art
        layoutParams = LinearLayout.LayoutParams(spriteWidth(), spriteHeight())
    }

    /**
     * 액션 버튼들: 내용 크기 그대로 놓고 8dp 간격으로 흐르게 한다.
     * 균등 분할로 늘리지 않으며, 좁으면 다음 줄로 넘어간다.
     */
    fun Activity.buttonRow(vararg buttons: Button): ChipFlowLayout =
        ChipFlowLayout(this).apply {
            buttons.forEach { btn -> addView(btn) }
        }

    fun View.gone() {
        visibility = View.GONE
    }

    fun View.show() {
        visibility = View.VISIBLE
    }
}
