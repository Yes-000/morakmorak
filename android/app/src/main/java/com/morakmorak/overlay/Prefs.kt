package com.morakmorak.overlay

import android.content.Context
import android.content.SharedPreferences

object Prefs {
    private fun sp(ctx: Context): SharedPreferences =
        ctx.getSharedPreferences("morakmorak", Context.MODE_PRIVATE)

    /** 캐릭터 표시 너비(px 단위 배율 2~4). */
    fun scale(ctx: Context): Int = sp(ctx).getInt("scale", 3)
    fun setScale(ctx: Context, v: Int) = sp(ctx).edit().putInt("scale", v).apply()

    fun nameplate(ctx: Context): Boolean = sp(ctx).getBoolean("nameplate", true)
    fun setNameplate(ctx: Context, v: Boolean) = sp(ctx).edit().putBoolean("nameplate", v).apply()

    /** 조용히 모드: 자동 말풍선·답장을 끈다. */
    fun quiet(ctx: Context): Boolean = sp(ctx).getBoolean("quiet", false)
    fun setQuiet(ctx: Context, v: Boolean) = sp(ctx).edit().putBoolean("quiet", v).apply()
}
