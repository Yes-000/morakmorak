package com.morakmorak.overlay

import android.content.Context
import android.content.SharedPreferences

enum class Edge { BOTTOM, TOP, LEFT, RIGHT }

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

    /** 캐릭터가 돌아다니는 가장자리. */
    fun edge(ctx: Context): Edge =
        runCatching { Edge.valueOf(sp(ctx).getString("edge", Edge.BOTTOM.name)!!) }
            .getOrDefault(Edge.BOTTOM)
    fun setEdge(ctx: Context, v: Edge) = sp(ctx).edit().putString("edge", v.name).apply()

    /** 캐릭터 투명도 30~100(%). */
    fun opacity(ctx: Context): Int = sp(ctx).getInt("opacity", 100)
    fun setOpacity(ctx: Context, v: Int) = sp(ctx).edit().putInt("opacity", v).apply()

    /** 숨긴 캐릭터 이름 집합. */
    fun hiddenChars(ctx: Context): Set<String> =
        sp(ctx).getStringSet("hiddenChars", emptySet()) ?: emptySet()
    fun setHiddenChars(ctx: Context, v: Set<String>) =
        sp(ctx).edit().putStringSet("hiddenChars", v).apply()

    /** 앞뒤 순서: 앞에 있는 이름이 맨 앞(위)에 온다. */
    fun order(ctx: Context): List<String> =
        (sp(ctx).getString("order", null)?.split(",")?.filter { it.isNotBlank() })
            ?: listOf("나", "서연", "지호", "민준")
    fun setOrder(ctx: Context, v: List<String>) =
        sp(ctx).edit().putString("order", v.joinToString(",")).apply()

    /** 캐릭터를 숨길 앱 패키지 집합. */
    fun hiddenApps(ctx: Context): Set<String> =
        sp(ctx).getStringSet("hiddenApps", emptySet()) ?: emptySet()
    fun setHiddenApps(ctx: Context, v: Set<String>) =
        sp(ctx).edit().putStringSet("hiddenApps", v).apply()

    fun hideInApps(ctx: Context): Boolean = sp(ctx).getBoolean("hideInApps", false)
    fun setHideInApps(ctx: Context, v: Boolean) =
        sp(ctx).edit().putBoolean("hideInApps", v).apply()

    /** 채팅 입력창 위치. -1이면 아직 정해진 위치 없음(내 캐릭터 근처에 뜬다). */
    fun inputX(ctx: Context): Int = sp(ctx).getInt("inputX", -1)
    fun inputY(ctx: Context): Int = sp(ctx).getInt("inputY", -1)
    fun setInputPos(ctx: Context, x: Int, y: Int) =
        sp(ctx).edit().putInt("inputX", x).putInt("inputY", y).apply()

    /** 설정 아이콘 위치. -1이면 기본 위치(우하단). */
    fun gearX(ctx: Context): Int = sp(ctx).getInt("gearX", -1)
    fun gearY(ctx: Context): Int = sp(ctx).getInt("gearY", -1)
    fun setGearPos(ctx: Context, x: Int, y: Int) =
        sp(ctx).edit().putInt("gearX", x).putInt("gearY", y).apply()
}
