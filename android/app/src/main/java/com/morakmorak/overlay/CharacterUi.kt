package com.morakmorak.overlay

import android.app.Activity
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView

/**
 * 캐릭터 에디터·공유 화면 공용 스타일. 메인 화면과 같은 규칙이다:
 * 핵심 액션만 진한 보라 알약, 나머지는 옅은 칩·카드, 선 아이콘만 쓴다.
 */
internal object CharacterUi {
    fun Activity.dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    fun Activity.pillBg(color: Int): GradientDrawable = GradientDrawable().apply {
        cornerRadius = dp(999).toFloat()
        setColor(color)
    }

    fun Activity.stylePrimary(btn: Button): Button = btn.apply {
        background = pillBg(0xFF6D5A7E.toInt())
        setTextColor(0xFFFFFCF7.toInt())
        setTypeface(typeface, android.graphics.Typeface.BOLD)
        isAllCaps = false
        stateListAnimator = null
        elevation = 0f
        minHeight = dp(38)
        minimumHeight = dp(38)
        minimumHeight = dp(42)
        textSize = 14f
        minWidth = 0
        setSingleLine(false)
        ellipsize = null
        includeFontPadding = false
        setPadding(dp(14), dp(4), dp(14), dp(4))
    }

    fun Activity.styleSoft(btn: Button): Button = btn.apply {
        background = pillBg(0xFFEAE4F2.toInt())
        setTextColor(0xFF6D5A7E.toInt())
        isAllCaps = false
        stateListAnimator = null
        elevation = 0f
        minHeight = dp(40)
        minimumHeight = dp(40)
        textSize = 13.5f
        minWidth = 0
        setSingleLine(false)
        ellipsize = null
        includeFontPadding = false
        setPadding(dp(12), dp(4), dp(12), dp(4))
    }

    fun Activity.styleChip(btn: Button, selected: Boolean): Button = btn.apply {
        background = pillBg(
            if (selected) 0xFF6D5A7E.toInt() else 0xFFEFE7DD.toInt(),
        )
        setTextColor(
            if (selected) 0xFFFFFCF7.toInt() else 0xFF6F675E.toInt(),
        )
        setTypeface(
            typeface,
            if (selected) android.graphics.Typeface.BOLD
            else android.graphics.Typeface.NORMAL,
        )
        isAllCaps = false
        stateListAnimator = null
        elevation = 0f
        minHeight = dp(42)
        minWidth = 0
        setSingleLine(false)
        ellipsize = null
        includeFontPadding = false
        textSize = 13f
        setPadding(dp(6), dp(3), dp(6), dp(3))
    }

    fun Activity.styleInput(edit: EditText): EditText = edit.apply {
        background = GradientDrawable().apply {
            cornerRadius = dp(14).toFloat()
            setColor(0xFFFFFCF7.toInt())
        }
        setPadding(dp(12), dp(8), dp(12), dp(8))
        textSize = 14f
        setHintTextColor(0xFFA79C8F.toInt())
        if (layoutParams == null) {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(0, dp(4), 0, dp(4)) }
        }
    }

    /** 테두리 없는 둥근 카드. */
    fun Activity.cardBox(fill: Int = 0xFFFFFCF7.toInt()): LinearLayout =
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(10), dp(12), dp(10))
            background = GradientDrawable().apply {
                cornerRadius = dp(20).toFloat()
                setColor(fill)
            }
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

    /** 가로 한 줄 액션 버튼들(균등 너비). */
    fun Activity.buttonRow(vararg buttons: Button): LinearLayout =
        LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            buttons.forEachIndexed { i, btn ->
                addView(
                    btn,
                    LinearLayout.LayoutParams(
                        0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f,
                    ).apply {
                        setMargins(
                            if (i == 0) 0 else dp(3), dp(3),
                            if (i == buttons.lastIndex) 0 else dp(3), dp(3),
                        )
                    },
                )
            }
        }

    fun View.gone() {
        visibility = View.GONE
    }

    fun View.show() {
        visibility = View.VISIBLE
    }
}
