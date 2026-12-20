package com.morakmorak.overlay

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView

/**
 * 카카오/Google 공식 형태 소셜 버튼.
 * - 카카오: 노란(#FEE500) 둥근 버튼 + 검은 말풍선 심볼 + "카카오 로그인"
 * - Google: 흰 버튼 + 4색 G 로고 + "Google 계정으로 로그인"
 * 이모지·글자 G·선 아이콘으로 대신하지 않는다. 브랜드 색은 테마와
 * 무관하게 공식 색을 유지한다.
 */
internal class SocialIconView(
    context: Context,
    private val provider: String,
) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val size = minOf(width, height).toFloat()
        if (size <= 0f) return
        val left = (width - size) / 2f
        val top = (height - size) / 2f
        canvas.save()
        canvas.translate(left, top)
        if (provider == "kakao") {
            canvas.scale(size / 24f, size / 24f)
            paint.color = 0xFF191919.toInt()
            canvas.drawPath(kakaoPath(), paint)
        } else {
            canvas.scale(size / 48f, size / 48f)
            for ((color, path) in googlePaths()) {
                paint.color = color
                canvas.drawPath(path, paint)
            }
        }
        canvas.restore()
    }

    /** 카카오 말풍선 심볼(공식 심볼 형태). */
    private fun kakaoPath(): Path = Path().apply {
        moveTo(12f, 3.5f)
        cubicTo(17f, 3.5f, 21f, 6.6f, 21f, 10.5f)
        cubicTo(21f, 14.4f, 17f, 17.5f, 12f, 17.5f)
        cubicTo(11.2f, 17.5f, 10.4f, 17.4f, 9.7f, 17.2f)
        lineTo(5.2f, 20f)
        quadTo(4.8f, 20.3f, 4.3f, 19.5f)
        lineTo(4.9f, 16.4f)
        cubicTo(3.2f, 15f, 3f, 12.8f, 3f, 10.5f)
        cubicTo(3f, 6.6f, 7f, 3.5f, 12f, 3.5f)
        close()
    }

    /** Google 4색 G 로고(공식 색·형태). */
    private fun googlePaths(): List<Pair<Int, Path>> = listOf(
        0xFFFFC107.toInt() to Path().apply {
            moveTo(43.6f, 20.1f)
            lineTo(42f, 20.1f); lineTo(42f, 20f); lineTo(24f, 20f)
            lineTo(24f, 28f); lineTo(35.3f, 28f)
            cubicTo(33.7f, 32.7f, 29.2f, 36f, 24f, 36f)
            cubicTo(17.4f, 36f, 12f, 30.6f, 12f, 24f)
            cubicTo(12f, 17.4f, 17.4f, 12f, 24f, 12f)
            cubicTo(27.1f, 12f, 29.9f, 13.2f, 32f, 15f)
            lineTo(37.7f, 9.3f)
            cubicTo(34.3f, 6.1f, 29.3f, 4f, 24f, 4f)
            cubicTo(13f, 4f, 4f, 13f, 4f, 24f)
            cubicTo(4f, 35f, 13f, 44f, 24f, 44f)
            cubicTo(35f, 44f, 44f, 35f, 44f, 24f)
            cubicTo(44f, 22.7f, 43.9f, 21.3f, 43.6f, 20.1f)
            close()
        },
        0xFFFF3D00.toInt() to Path().apply {
            moveTo(6.3f, 14.7f)
            lineTo(12.9f, 19.5f)
            cubicTo(14.7f, 15.1f, 19f, 12f, 24f, 12f)
            cubicTo(27.1f, 12f, 29.9f, 13.2f, 32f, 15f)
            lineTo(37.7f, 9.3f)
            cubicTo(34.3f, 6.1f, 29.3f, 4f, 24f, 4f)
            cubicTo(16.3f, 4f, 9.7f, 8.3f, 6.3f, 14.7f)
            close()
        },
        0xFF4CAF50.toInt() to Path().apply {
            moveTo(24f, 44f)
            cubicTo(29.9f, 44f, 35f, 41.8f, 38.8f, 38.2f)
            lineTo(33.1f, 33.4f)
            cubicTo(31f, 35.6f, 27.7f, 36.8f, 24f, 36.8f)
            cubicTo(18.9f, 36.8f, 14.6f, 33.5f, 13f, 28.9f)
            lineTo(6.5f, 33.9f)
            cubicTo(9.5f, 39.6f, 16.2f, 44f, 24f, 44f)
            close()
        },
        0xFF1976D2.toInt() to Path().apply {
            moveTo(43.6f, 20.1f)
            lineTo(42f, 20.1f); lineTo(42f, 20f); lineTo(24f, 20f)
            lineTo(24f, 28f); lineTo(35.3f, 28f)
            cubicTo(34.5f, 30.2f, 33.1f, 32.2f, 31.2f, 33.6f)
            lineTo(37.4f, 38.8f)
            cubicTo(36.9f, 39.2f, 44f, 34f, 44f, 24f)
            cubicTo(44f, 22.7f, 43.9f, 21.3f, 43.6f, 20.1f)
            close()
        },
    )
}

/**
 * 공식 형태 소셜 로그인 버튼 한 개. 준비 안 된 제공자는 비활성으로
 * 두고 라벨에 준비 중을 붙인다.
 */
internal fun Context.socialLoginButton(
    provider: String,
    ready: Boolean,
    onClick: () -> Unit,
): LinearLayout {
    val kakao = provider == "kakao"
    val label = when {
        kakao && ready -> "카카오 로그인"
        kakao -> "카카오 로그인 · 준비 중"
        ready -> "Google 계정으로 로그인"
        else -> "Google 계정으로 로그인 · 준비 중"
    }
    return LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        minimumHeight = dp(48)
        setPadding(dp(16), dp(8), dp(16), dp(8))
        background = with(UiTheme) {
            if (kakao) {
                shadowBg(0xFFFEE500.toInt(), 0xFFFEE500.toInt(), 12, 1, 2)
            } else {
                shadowBg(0xFFFFFFFF.toInt(), 0xFFDADCE0.toInt(), 12, 1, 2)
            }
        }
        elevation = 0f
        isClickable = ready
        isFocusable = ready
        isEnabled = ready
        alpha = if (ready) 1f else 0.35f
        contentDescription = label
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { setMargins(0, dp(4), 0, dp(4)) }
        addView(
            SocialIconView(this@socialLoginButton, provider),
            LinearLayout.LayoutParams(dp(20), dp(20)),
        )
        addView(
            TextView(this@socialLoginButton).apply {
                text = label
                textSize = 15f
                gravity = Gravity.CENTER
                setTextColor(0xFF191919.toInt())
                setTypeface(typeface, android.graphics.Typeface.BOLD)
                setSingleLine(false)
                ellipsize = null
                breakStrategy = android.text.Layout.BREAK_STRATEGY_SIMPLE
                setPadding(dp(8), 0, dp(28), 0)
            },
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        if (ready) setOnClickListener { onClick() }
    }
}
