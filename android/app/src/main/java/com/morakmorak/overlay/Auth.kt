package com.morakmorak.overlay

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.spec.GCMParameterSpec

/**
 * 그룹 멤버 한 명. characterColor는 ARGB 정수(0이면 종류 기본색).
 * 활동은 2단계다: 상위는 공유를 켠 멤버만 [activityShare]=true와
 * 문구가 오고, 세부는 눈까지 뜬 멤버만 [activityDetailShare]=true와
 * 세부 문구가 온다(기본 켜짐). 꺼져 있으면 서버가 null로 내려준다.
 */
data class GroupMember(
    val id: String,
    val name: String,
    val role: String,
    val characterVariant: String,
    val characterColor: Int,
    val presence: String,
    val activityShare: Boolean = false,
    val activity: String? = null,
    val activityDetailShare: Boolean = false,
    val activityDetail: String? = null,
    val activityDetailUrl: String? = null,
    /** 적용 중인 자체 제작 캐릭터. 있으면 프리셋 대신 이 그림을 그린다. */
    val customCharacter: AppliedCustomCharacter? = null,
)

/**
 * 그룹 한 개. 정원은 본인 포함 [GroupLogic.CAPACITY]명,
 * 오버레이 표시는 최대 [GroupLogic.MAX_VISIBLE_GROUPS]개 그룹까지다.
 * inviteCode는 고정 평문 그룹코드(만료·재발급·폐기 없음)다.
 * 그룹 목록 응답에 포함되며, 화면에는 마스킹해 보여주고 복사는 원본으로 한다.
 * 캐시(JSON)에는 저장하지 않아 목록을 받기 전에는 null일 수 있다.
 */
data class MorakGroup(
    val id: String,
    val name: String,
    val ownerId: String,
    val role: String,
    val memberCount: Int,
    val capacity: Int,
    val visible: Boolean,
    val inviteCode: String?,
    val members: List<GroupMember>,
) {
    val isOwner: Boolean get() = role == "owner"
}

/** 표시 그룹 멤버를 중복 제거한 결과. 소속 그룹 id·이름을 모두 들고 있다. */
data class DisplayGroupMember(
    val member: GroupMember,
    val groupIds: List<String>,
    val groupNames: List<String>,
)

/**
 * 그룹 이벤트 한 건(공·커지기·채팅·파일).
 * groupId/groupName은 그룹 이벤트일 때만, [attachment]는 type=file일 때만 있다.
 */
data class GroupEvent(
    val id: Long,
    val fromId: String,
    val fromName: String,
    val type: String,
    val body: String?,
    val createdAtMs: Long,
    val groupId: String?,
    val groupName: String?,
    val attachment: AttachmentMeta? = null,
)

/**
 * 계정 API 클라이언트 (안드로이드).
 * 토큰은 Android Keystore 키로 AES-GCM 암호화해 저장한다(평문 저장 금지).
 * 캐릭터 위치/드래그는 서버로 보내지 않는다.
 */
object Auth {
    const val API_BASE = "https://morakmorak-api.minminy1346.workers.dev"
    private const val PREFS = "morakmorak-auth"
    private const val KEY_ALIAS = "morakmorak-token-key"

    data class User(
        val id: String,
        val email: String?,
        val name: String,
        val friendCode: String,
        /** 로그인 방식: 'kakao'|'google'|'email'|null(서버 계약). */
        val authProvider: String? = null,
        /** 서버에 적용 중인 자체 제작 캐릭터(로그인 응답). 없으면 null. */
        val customCharacter: AppliedCustomCharacter? = null,
    )

    // ---------- 토큰 안전 저장 ----------
    private fun secretKey(): javax.crypto.SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build(),
        )
        return gen.generateKey()
    }

    /** Keystore 키로 암호화해 저장한다(토큰·PKCE verifier 공용). */
    private fun saveSecret(context: Context, key: String, value: String) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, secretKey())
        val encrypted = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(
                "${key}_iv",
                Base64.encodeToString(cipher.iv, Base64.NO_WRAP),
            )
            .putString(
                "${key}_enc",
                Base64.encodeToString(encrypted, Base64.NO_WRAP),
            )
            .apply()
    }

    private fun loadSecret(context: Context, key: String): String? {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val iv = prefs.getString("${key}_iv", null) ?: return null
        val enc = prefs.getString("${key}_enc", null) ?: return null
        return try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(
                Cipher.DECRYPT_MODE, secretKey(),
                GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)),
            )
            String(cipher.doFinal(Base64.decode(enc, Base64.NO_WRAP)), Charsets.UTF_8)
        } catch (e: Exception) {
            null
        }
    }

    fun saveToken(context: Context, token: String) =
        saveSecret(context, "token", token)

    fun loadToken(context: Context): String? = loadSecret(context, "token")

    // ---------- 딥링크 기기 바인딩(PKCE) ----------
    //
    // 소셜 로그인 시작 때 verifier를 만들어 암호화해 보관하고,
    // 해시(code_challenge)만 start URL에 싣는다. 딥링크 code를
    // 교환할 때 code_verifier를 제출해 이 기기에서 시작한
    // 로그인인지 서버가 확인한다. 계약: 파라미터명은
    // code_challenge / code_verifier.

    /** 새 verifier를 만들어 보관하고 code_challenge를 돌려준다. */
    private fun beginOAuthBinding(context: Context): String {
        val bytes = ByteArray(PkceLogic.VERIFIER_BYTES)
        java.security.SecureRandom().nextBytes(bytes)
        val verifier = PkceLogic.verifierFromBytes(bytes)
        saveSecret(context, "oauth_verifier", verifier)
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putLong("oauth_verifier_at", System.currentTimeMillis())
            .apply()
        return PkceLogic.challengeFor(verifier)
    }

    /** 보관 중인 verifier. 없거나 만료됐으면 지우고 null. */
    private fun takeOAuthVerifier(context: Context): String? {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val createdAt = prefs.getLong("oauth_verifier_at", 0L)
        val verifier = loadSecret(context, "oauth_verifier")
        if (!PkceLogic.isValidVerifier(verifier) ||
            !PkceLogic.isFresh(createdAt, System.currentTimeMillis())
        ) {
            clearOAuthVerifier(context)
            return null
        }
        return verifier
    }

    /** 로그인 취소·교환 완료 뒤 verifier를 지운다. */
    fun clearOAuthVerifier(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .remove("oauth_verifier_iv")
            .remove("oauth_verifier_enc")
            .remove("oauth_verifier_at")
            .apply()
    }

    fun saveUser(context: Context, user: User) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString("user_id", user.id)
            .putString("user_email", user.email)
            .putString("user_name", user.name)
            .putString("user_code", user.friendCode)
            .putString("user_auth_provider", user.authProvider)
            .apply()
    }

    fun loadUser(context: Context): User? {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val id = prefs.getString("user_id", null) ?: return null
        if (loadToken(context) == null) return null
        return User(
            id,
            prefs.getString("user_email", null),
            prefs.getString("user_name", "") ?: "",
            prefs.getString("user_code", "") ?: "",
            authProvider = AccountLogic.normalizeAuthProvider(
                prefs.getString("user_auth_provider", null),
            ),
        )
    }

    /** 닉네임 변경이 서버에 반영됐을 때 저장된 계정 이름도 함께 맞춘다. */
    fun updateSavedUserName(context: Context, name: String) {
        val user = loadUser(context) ?: return
        saveUser(context, user.copy(name = name))
    }

    fun clear(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply()
        // 로그아웃하면 서버 파생 로컬 데이터(그룹·채팅·커서·재전송 큐)와
        // 첨부 원본 캐시를 함께 지운다. 본인 로컬 기록(감연 등)은 남는다.
        Prefs.clearServerDerivedData(context)
        AttachmentCache.clearAll(context)
        PendingAttachment.clearAll(context)
    }

    // ---------- API ----------
    class ApiException(
        val code: String,
        val status: Int = 0,
        /** 서버가 그대로 보여주라고 준 안내 문구(메일 실패 등). */
        val serverMessage: String? = null,
    ) : Exception(code)

    private fun call(
        context: Context,
        path: String,
        method: String = "GET",
        body: JSONObject? = null,
    ): JSONObject {
        val conn = URL(API_BASE + path).openConnection() as HttpURLConnection
        conn.requestMethod = method
        conn.connectTimeout = 10000
        conn.readTimeout = 10000
        conn.setRequestProperty("Content-Type", "application/json")
        conn.setRequestProperty("X-Platform", "android")
        loadToken(context)?.let { conn.setRequestProperty("Authorization", "Bearer $it") }
        if (body != null) {
            conn.doOutput = true
            conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
        }
        val status = conn.responseCode
        val text = (if (status in 200..299) conn.inputStream else conn.errorStream)
            ?.bufferedReader()?.readText() ?: "{}"
        val json = try { JSONObject(text) } catch (e: Exception) { JSONObject() }
        if (status !in 200..299) throw ApiException(
            json.optString("error", "unknown"), status,
            json.optString("message").ifBlank { null },
        )
        return json
    }

    private fun parseUser(json: JSONObject): User {
        val u = json.getJSONObject("user")
        return User(
            u.getString("id"),
            if (u.isNull("email")) null else u.optString("email"),
            u.optString("name"),
            u.optString("friendCode"),
            authProvider = AccountLogic.normalizeAuthProvider(
                if (u.isNull("authProvider")) null else u.optString("authProvider"),
            ),
            customCharacter = parseAppliedCustom(u.optJSONObject("customCharacter")),
        )
    }

    /** 가입/재설정 직후 한 번만 보여줄 복구 코드. */
    var lastRecoveryCode: String? = null

    /** 가입 직후 인증 메일 발송 실패 안내(성공이면 null). 화면에 한 번 보여준다. */
    var lastMailMessage: String? = null

    /**
     * 백그라운드 스레드에서 호출할 것.
     * [termsAgreed]/[privacyAgreed]는 가입 화면 필수 동의 체크값이다.
     * 둘 다 true가 아니면 서버가 가입을 거부한다.
     */
    fun register(
        context: Context,
        email: String,
        password: String,
        name: String,
        termsAgreed: Boolean,
        privacyAgreed: Boolean,
    ): User {
        val consent = JSONObject()
            .put("termsAgreed", termsAgreed)
            .put("privacyAgreed", privacyAgreed)
            .put("termsVersion", AccountLogic.TERMS_VERSION)
            .put("privacyVersion", AccountLogic.PRIVACY_VERSION)
        val json = call(
            context, "/auth/register", "POST",
            JSONObject().put("email", email).put("password", password)
                .put("name", name).put("consent", consent),
        )
        saveToken(context, json.getString("token"))
        lastRecoveryCode = json.optString("recoveryCode").ifBlank { null }
        val mail = json.optJSONObject("verificationEmail")
        lastMailMessage = if (mail != null && !mail.optBoolean("sent")) {
            mail.optString("message").ifBlank { null }
        } else null
        return parseUser(json).also { saveUser(context, it) }
    }

    fun login(context: Context, email: String, password: String): User {
        val json = call(
            context, "/auth/login", "POST",
            JSONObject().put("email", email).put("password", password),
        )
        saveToken(context, json.getString("token"))
        return parseUser(json).also { saveUser(context, it) }
    }

    /**
     * 딥링크 code 교환. 이 기기에서 시작한 로그인이면 보관 중인
     * code_verifier를 함께 제출한다(기기 바인딩). 서버가 응답한
     * 뒤에는 성공·실패 모두 verifier를 지운다. 네트워크 오류로
     * 응답 자체를 못 받은 경우에만 남겨 재시도를 허용한다.
     */
    fun exchange(context: Context, code: String): User {
        val body = JSONObject().put("code", code)
        takeOAuthVerifier(context)?.let { body.put("code_verifier", it) }
        val json = try {
            call(context, "/auth/exchange", "POST", body)
        } catch (e: ApiException) {
            clearOAuthVerifier(context)
            throw e
        }
        clearOAuthVerifier(context)
        saveToken(context, json.getString("token"))
        return parseUser(json).also { saveUser(context, it) }
    }

    /** 내 계정 정보 새로고침(로그인 방식 등). 저장까지 맞춘다. */
    fun refreshMe(context: Context): User {
        val json = call(context, "/me")
        return parseUser(json).also { saveUser(context, it) }
    }

    /**
     * 계정 삭제(DELETE /me). 이메일 계정은 비밀번호 재확인,
     * 소셜 계정은 확인 문구로 삭제한다(서버 계약).
     * 성공하면 로컬 토큰·그룹 캐시도 함께 지운다.
     */
    fun deleteAccount(context: Context, password: String?) {
        val body = if (password != null) {
            JSONObject().put("password", password)
        } else {
            JSONObject().put("confirm", "DELETE")
        }
        call(context, "/me", "DELETE", body)
        ActivitySyncer.reset()
        clear(context)
    }

    fun logout(context: Context) {
        try { call(context, "/auth/logout", "POST", JSONObject()) } catch (e: Exception) { /* 무시 */ }
        // 다음 계정에 이전 계정의 활동 동기화 확인 기록이 남지 않게 한다.
        ActivitySyncer.reset()
        clear(context)
    }

    data class Providers(
        val kakao: Boolean,
        val google: Boolean,
        /** 재설정 메일 발송 연동 여부. false면 복구 코드가 본선이다. */
        val emailMail: Boolean,
    )

    /** 카카오/구글 키 등록 여부와 재설정 메일 연동 여부. */
    fun providers(context: Context): Providers {
        val json = call(context, "/auth/providers")
        return Providers(
            kakao = json.optBoolean("kakao"),
            google = json.optBoolean("google"),
            emailMail = json.optBoolean("emailMail"),
        )
    }

    /**
     * 복구 코드로 비밀번호 재설정. 새 복구 코드를 돌려준다.
     * 기존 세션은 서버에서 전부 폐기된다.
     */
    fun resetPassword(
        context: Context,
        email: String,
        recoveryCode: String,
        newPassword: String,
    ): String? {
        val json = call(
            context, "/auth/reset-password", "POST",
            JSONObject().put("email", email)
                .put("recoveryCode", recoveryCode)
                .put("newPassword", newPassword),
        )
        return json.optString("recoveryCode").ifBlank { null }
    }

    /** 재설정 링크 메일 요청. 서버 안내 문구를 돌려준다(계정 존재 비노출). */
    fun requestPasswordResetMail(context: Context, email: String): String? {
        val json = call(
            context, "/auth/password-reset/request", "POST",
            JSONObject().put("email", email),
        )
        return json.optString("message").ifBlank { null }
    }

    data class AppConfig(
        val noticeId: Int,
        val noticeTitle: String?,
        val noticeBody: String?,
        val minVersionCode: Int,
        val latestVersionCode: Int,
        val latestKnown: Boolean,
        val maintenance: Boolean,
    )

    /** 공지·최소 버전·점검 모드 확인. 실패하면 호출 쪽이 조용히 무시한다. */
    fun appConfig(context: Context): AppConfig {
        val json = call(context, "/app-config")
        val notice = if (json.isNull("notice")) null else json.getJSONObject("notice")
        return AppConfig(
            noticeId = notice?.optInt("id", 0) ?: 0,
            noticeTitle = notice?.optString("title")?.ifBlank { null },
            noticeBody = notice?.optString("body")?.ifBlank { null },
            minVersionCode = json.optInt("minVersionCode", 0),
            latestVersionCode = json.optInt("latestVersionCode", 0),
            latestKnown = json.optBoolean("latestVersionKnown", false),
            maintenance = json.optBoolean("maintenance", false),
        )
    }

    /**
     * 소셜 로그인 시작 URL. 이 기기의 code_challenge를 실어
     * 딥링크 복귀 code가 이 기기에서만 교환되게 묶는다.
     * 부를 때마다 새 verifier를 만들므로 이전 시도는 무효가 된다.
     * [consentAgreed]는 가입 화면 필수 동의 체크를 모두 마친 경우에만
     * true로 넘긴다. 서버는 신규 가입 때만 검사·기록하고 기존 계정
     * 로그인에는 소급 강제하지 않는다.
     */
    fun socialStartUrl(
        context: Context,
        provider: String,
        consentAgreed: Boolean,
    ): String {
        val challenge = beginOAuthBinding(context)
        val consent = if (consentAgreed) {
            "&consent_terms_version=${AccountLogic.TERMS_VERSION}" +
                "&consent_privacy_version=${AccountLogic.PRIVACY_VERSION}" +
                "&platform=android"
        } else ""
        return "$API_BASE/auth/oauth/$provider/start" +
            "?redirect=morakmorak%3A%2F%2Fauth" +
            "&code_challenge=$challenge&code_challenge_method=S256" + consent
    }

    // ---------- 그룹 ----------
    //
    // 정원 본인 포함 5명, 표시 그룹 최대 2개. 그룹코드는 고정 평문이라
    // 그룹 목록 응답에 포함된다. 캐시에는 저장하지 않는다(평문 보관 금지).
    // 모든 메서드는 백그라운드 스레드에서 호출할 것.

    private fun enc(segment: String): String =
        URLEncoder.encode(segment, "UTF-8").replace("+", "%20")

    private fun parseMember(json: JSONObject): GroupMember {
        val variant = json.optString("characterVariant", "cushion")
            .takeIf { it in PixelData.maps } ?: "cushion"
        val colorRaw = json.opt("characterColor")
        var color = when (colorRaw) {
            is Number -> colorRaw.toInt()
            is String -> GroupLogic.parseColorArgb(colorRaw)
            else -> 0
        }
        // 서버는 기본색도 hex로 내려준다. 종류 기본 주색과 같으면
        // 0(기본색)으로 되돌려 음영까지 원래 팔레트대로 그린다.
        val defaultMain = PixelData.bodyChars[variant]?.let {
            PixelData.palette[it.main]
        }
        if (color != 0 && color == defaultMain) color = 0
        return GroupMember(
            id = json.optString("id"),
            name = json.optString("name"),
            role = json.optString("role", "member"),
            characterVariant = variant,
            characterColor = color,
            presence = json.optString("presence", "offline")
                .takeIf { it == "online" || it == "away" || it == "offline" }
                ?: "offline",
            activityShare = json.optBoolean(
                "activityShare", json.optBoolean("activity_share", false),
            ),
            // 공유 꺼짐이면 서버가 null을 주지만, 혹시 문구가 와도 버린다.
            activity = if (
                json.optBoolean(
                    "activityShare", json.optBoolean("activity_share", false),
                ) && !json.isNull("activity")
            ) {
                json.optString("activity").trim().take(40)
                    .takeIf { it.isNotBlank() }
            } else null,
            activityDetailShare = json.optBoolean(
                "activityDetailShare",
                json.optBoolean("activity_detail_share", false),
            ),
            // 세부는 상위+눈을 모두 켠 경우에만 받는다(눈 감음 방어).
            activityDetail = if (
                json.optBoolean(
                    "activityShare", json.optBoolean("activity_share", false),
                ) && json.optBoolean(
                    "activityDetailShare",
                    json.optBoolean("activity_detail_share", false),
                ) && !json.isNull("activityDetail")
            ) {
                json.optString("activityDetail").trim().take(40)
                    .takeIf { it.isNotBlank() }
            } else null,
            // 링크도 세부와 같은 게이트: 눈이 감기면 받지 않는다.
            activityDetailUrl = if (
                json.optBoolean(
                    "activityShare", json.optBoolean("activity_share", false),
                ) && json.optBoolean(
                    "activityDetailShare",
                    json.optBoolean("activity_detail_share", false),
                ) && !json.isNull("activityDetailUrl")
            ) {
                AutoActivityLogic.validDetailUrl(
                    json.optString("activityDetailUrl"),
                )
            } else null,
            customCharacter = parseAppliedCustom(json.optJSONObject("customCharacter")),
        )
    }

    /** 그룹 JSON 파싱. Prefs의 표시 그룹 캐시 복원에도 쓴다. */
    fun parseGroup(json: JSONObject): MorakGroup {
        val membersJson = json.optJSONArray("members") ?: JSONArray()
        val members = (0 until membersJson.length()).mapNotNull { i ->
            membersJson.optJSONObject(i)?.let { parseMember(it) }
        }.filter { it.id.isNotBlank() }
        return MorakGroup(
            id = json.optString("id"),
            name = json.optString("name"),
            ownerId = json.optString("ownerId"),
            role = json.optString("role", "member"),
            memberCount = json.optInt("memberCount", members.size),
            capacity = json.optInt("capacity", GroupLogic.CAPACITY),
            visible = json.optBoolean("visible", false),
            inviteCode = if (json.isNull("inviteCode")) null
            else json.optString("inviteCode").trim().takeIf { it.isNotBlank() },
            members = members,
        )
    }

    /** 그룹을 캐시 저장용 JSON으로. 고정 그룹코드도 평문이라 캐시에 넣지 않는다. */
    fun groupToJson(group: MorakGroup): JSONObject {
        val members = JSONArray()
        group.members.forEach { m ->
            members.put(
                JSONObject()
                    .put("id", m.id).put("name", m.name).put("role", m.role)
                    .put("characterVariant", m.characterVariant)
                    .put("characterColor", GroupLogic.formatColorHex(m.characterColor)
                        ?: JSONObject.NULL)
                    .put("presence", m.presence)
                    .put("activityShare", m.activityShare)
                    .put(
                        "activity",
                        if (m.activityShare) m.activity ?: JSONObject.NULL
                        else JSONObject.NULL,
                    )
                    .put("activityDetailShare", m.activityDetailShare)
                    .put(
                        "activityDetail",
                        if (m.activityShare && m.activityDetailShare) {
                            m.activityDetail ?: JSONObject.NULL
                        } else JSONObject.NULL,
                    )
                    .put(
                        "activityDetailUrl",
                        if (m.activityShare && m.activityDetailShare) {
                            m.activityDetailUrl ?: JSONObject.NULL
                        } else JSONObject.NULL,
                    )
                    .put(
                        "customCharacter",
                        m.customCharacter?.let { appliedCustomToJson(it) }
                            ?: JSONObject.NULL,
                    ),
            )
        }
        return JSONObject()
            .put("id", group.id).put("name", group.name)
            .put("ownerId", group.ownerId).put("role", group.role)
            .put("memberCount", group.memberCount).put("capacity", group.capacity)
            .put("visible", group.visible)
            .put("members", members)
    }

    private fun extractGroup(json: JSONObject): MorakGroup? {
        val groupJson = json.optJSONObject("group")
            ?: json.takeIf { it.has("id") && it.has("name") }
            ?: return null
        return parseGroup(groupJson).takeIf { it.id.isNotBlank() }
    }

    /** 내 그룹 목록. */
    fun groups(context: Context): List<MorakGroup> {
        val json = call(context, "/groups")
        val arr = json.optJSONArray("groups") ?: JSONArray()
        return (0 until arr.length()).mapNotNull { i ->
            arr.optJSONObject(i)?.let { parseGroup(it) }
        }.filter { it.id.isNotBlank() }
    }

    /**
     * 그룹 생성. (그룹, 그룹코드) — 고정 코드라 이후 목록 응답에도
     * 포함되고, 그룹 카드에서 언제든 복사할 수 있다.
     * [clientRequestId]는 멱등키다. 같은 키로 다시 보내면 서버가 같은
     * 그룹을 돌려줘, 렉·재시도로 그룹이 중복 생성되지 않는다.
     * 호출 쪽은 한 번의 시도(같은 이름 재시도 포함)에 같은 키를 유지하고,
     * 성공하면 버린다.
     */
    fun createGroup(
        context: Context,
        name: String,
        clientRequestId: String = java.util.UUID.randomUUID().toString(),
    ): Pair<MorakGroup?, String?> {
        val json = call(
            context, "/groups", "POST",
            JSONObject().put("name", name).put("clientRequestId", clientRequestId),
        )
        val code = json.optString("inviteCode").trim()
            .takeIf { it.isNotBlank() }
        val group = extractGroup(json)?.let {
            if (it.inviteCode == null && code != null) {
                it.copy(inviteCode = code)
            } else it
        }
        return group to (code ?: group?.inviteCode)
    }

    /** 그룹코드로 가입. */
    fun joinGroup(context: Context, code: String): MorakGroup? {
        val json = call(context, "/groups/join", "POST", JSONObject().put("code", code))
        return extractGroup(json)
    }

    /** 그룹 이름 변경(방장). */
    fun renameGroup(context: Context, groupId: String, name: String) {
        call(context, "/groups/${enc(groupId)}", "PATCH", JSONObject().put("name", name))
    }

    /**
     * 오버레이 표시 켜기/끄기. 표시 그룹이 이미 2개면 서버가 409를 준다.
     * 클라이언트에서도 먼저 막지만 최종 판정은 서버다.
     */
    fun setGroupVisibility(context: Context, groupId: String, visible: Boolean) {
        call(
            context, "/groups/${enc(groupId)}/visibility", "PUT",
            JSONObject().put("visible", visible),
        )
    }

    /** 그룹 나가기. */
    fun leaveGroup(context: Context, groupId: String) {
        call(context, "/groups/${enc(groupId)}/leave", "POST", JSONObject())
    }

    /** 멤버 내보내기(방장). */
    fun removeGroupMember(context: Context, groupId: String, userId: String) {
        call(context, "/groups/${enc(groupId)}/members/${enc(userId)}", "DELETE")
    }

    /** 그룹 삭제(방장). */
    fun deleteGroup(context: Context, groupId: String) {
        call(context, "/groups/${enc(groupId)}", "DELETE")
    }

    /**
     * 그룹 이벤트 전송. type은 ball(공)·grow(커지기)·chat(채팅)·file(첨부),
     * body는 채팅일 때만 본문, attachmentId는 파일일 때만 첨부 id다.
     */
    /**
     * [clientRequestId]는 멱등키다. 채팅 재전송 큐가 같은 키로
     * 다시 보내도 서버에 한 번만 기록된다.
     */
    fun sendGroupEvent(
        context: Context,
        groupId: String,
        type: String,
        body: String? = null,
        attachmentId: String? = null,
        clientRequestId: String? = null,
    ) {
        val payload = JSONObject().put("type", type)
        if (body != null) payload.put("body", body)
        if (attachmentId != null) payload.put("attachmentId", attachmentId)
        if (clientRequestId != null) {
            payload.put("clientRequestId", clientRequestId)
        }
        call(context, "/groups/${enc(groupId)}/events", "POST", payload)
    }

    /** 첨부 메타 JSON 파싱. 키 이름이 조금 달라도 읽을 수 있게 넉넉히 본다. */
    fun parseAttachment(json: JSONObject?, fallbackId: String? = null): AttachmentMeta? {
        val id = json?.optString("id")?.takeIf { it.isNotBlank() }
            ?: json?.optString("attachmentId")?.takeIf { it.isNotBlank() }
            ?: json?.optString("attachment_id")?.takeIf { it.isNotBlank() }
            ?: fallbackId?.takeIf { it.isNotBlank() }
            ?: return null
        val rawName = listOf("fileName", "filename", "name", "originalName")
            .firstNotNullOfOrNull { key ->
                json?.optString(key)?.takeIf { it.isNotBlank() }
            } ?: "첨부파일"
        val rawMime = listOf("mimeType", "mime_type", "contentType", "mime")
            .firstNotNullOfOrNull { key ->
                json?.optString(key)?.takeIf { it.isNotBlank() }
            }
        val size = listOf("sizeBytes", "size", "byteSize", "bytes")
            .firstNotNullOfOrNull { key ->
                json?.takeIf { it.has(key) && !it.isNull(key) }?.optLong(key)
            } ?: 0L
        return AttachmentMeta(
            id = id,
            fileName = AttachmentLogic.sanitizeFileName(rawName),
            mimeType = AttachmentLogic.normalizeMime(rawMime)
                ?: "application/octet-stream",
            sizeBytes = size.coerceAtLeast(0L),
        )
    }

    /** [sinceId] 이후 이벤트 폴링. 그룹 이벤트는 group_id/group_name을 포함한다. */
    /** 첫 폴링용: 과거 이벤트를 받지 않고 최신 커서만 가져온다. */
    fun latestEventCursor(context: Context): Long {
        val json = call(context, "/events?since=latest")
        return json.optLong("cursor", 0L).coerceAtLeast(0L)
    }

    fun eventsSince(context: Context, sinceId: Long): List<GroupEvent> {
        val json = call(context, "/events?since=${sinceId.coerceAtLeast(0L)}")
        val arr = json.optJSONArray("events") ?: JSONArray()
        return (0 until arr.length()).mapNotNull { i ->
            val e = arr.optJSONObject(i) ?: return@mapNotNull null
            val id = e.optLong("id", 0L)
            if (id <= 0L) return@mapNotNull null
            GroupEvent(
                id = id,
                fromId = e.optString("from_id").ifBlank { e.optString("fromId") },
                fromName = e.optString("from_name").ifBlank { e.optString("fromName") },
                type = e.optString("type"),
                body = if (e.isNull("body")) null
                    else e.optString("body").takeIf { it.isNotBlank() },
                createdAtMs = GroupLogic.normalizeEventTimeMs(
                    if (e.has("created_at")) e.optLong("created_at")
                    else e.optLong("createdAt"),
                ),
                groupId = e.optString("group_id").ifBlank { e.optString("groupId") }
                    .takeIf { it.isNotBlank() },
                groupName = e.optString("group_name").ifBlank { e.optString("groupName") }
                    .takeIf { it.isNotBlank() },
                attachment = parseAttachment(
                    e.optJSONObject("attachment"),
                    fallbackId = e.optString("attachmentId")
                        .ifBlank { e.optString("attachment_id") }
                        .takeIf { it.isNotBlank() },
                ),
            )
        }.sortedBy { it.id }
    }

    /**
     * 닉네임 변경: PUT /me/profile {displayName}.
     * 응답에 새 이름이 있으면 그 값을, 없으면 보낸 값을 돌려준다.
     * 백그라운드 스레드에서 호출할 것.
     */
    fun updateMyProfile(context: Context, displayName: String): String {
        val json = call(
            context, "/me/profile", "PUT",
            JSONObject().put("displayName", displayName),
        )
        val saved = json.optJSONObject("user")?.optString("name")
            ?.takeIf { it.isNotBlank() }
            ?: json.optString("displayName").takeIf { it.isNotBlank() }
            ?: displayName
        updateSavedUserName(context, saved)
        return saved
    }

    /**
     * 활동 공유 동기화(2단계): PUT /me/activity.
     * 상위를 켜면 상위 문구를, 눈까지 뜬 경우에만 세부 문구를 보낸다.
     * 눈이 감겨 있으면 세부 문구는 보내지 않고 서버 세부도 비운다.
     * 상위가 꺼짐이면 두 문구 모두 비우고 눈 선호만 남긴다.
     * 백그라운드 스레드에서 호출할 것.
     */
    fun updateMyActivity(
        context: Context,
        share: Boolean,
        activity: String?,
        detailShare: Boolean = false,
        detail: String? = null,
        detailUrl: String? = null,
    ) {
        val payload = JSONObject().put("share", share)
            .put("detailShare", detailShare)
        if (share && !activity.isNullOrBlank()) {
            payload.put("activity", activity.trim().take(40))
        } else {
            payload.put("activity", JSONObject.NULL)
        }
        if (share && detailShare && !detail.isNullOrBlank()) {
            payload.put("detail", detail.trim().take(40))
            payload.put(
                "detailUrl",
                AutoActivityLogic.validDetailUrl(detailUrl) ?: JSONObject.NULL,
            )
        } else {
            payload.put("detail", JSONObject.NULL)
            payload.put("detailUrl", JSONObject.NULL)
        }
        call(context, "/me/activity", "PUT", payload)
    }

    /**
     * 파일 업로드: POST /attachments에 raw body로 보내고
     * x-file-name(퍼센트 인코딩)·x-mime-type과 x-group-id 또는
     * x-recipient-id 헤더로 대상을 알린다. 응답 첨부 메타를 돌려준다.
     * 그룹 전송은 이후 type=file 이벤트를 따로 보낸다.
     * 백그라운드 스레드에서 호출할 것.
     */
    fun uploadAttachment(
        context: Context,
        groupId: String?,
        recipientId: String?,
        fileName: String,
        mimeType: String,
        bytes: ByteArray,
    ): AttachmentMeta {
        require(groupId != null || recipientId != null) { "첨부 대상이 없어요" }
        // 사진 메타데이터(EXIF 등)는 어떤 경로로 왔든 보내기 전에
        // 지운다. 선택 단계에서 이미 지웠으면 그대로 통과한다.
        // 정리할 수 없는 사진은 원본을 보내지 않는다.
        val (sendBytes, sendMime, sendName) =
            if (ImageSanitizer.needsSanitize(mimeType)) {
                val sanitized = ImageSanitizer.sanitize(bytes, mimeType)
                    ?: throw ApiException("invalid_attachment")
                if (sanitized.bytes.size > AttachmentLogic.MAX_BYTES) {
                    throw ApiException("attachment_too_large")
                }
                val name = if (sanitized.mimeType == mimeType) {
                    fileName
                } else {
                    val stem = fileName.substringBeforeLast('.')
                    val ext = when (sanitized.mimeType) {
                        "image/jpeg" -> "jpg"
                        "image/png" -> "png"
                        "image/webp" -> "webp"
                        else -> fileName.substringAfterLast('.', "")
                    }
                    if (ext.isBlank()) stem else "$stem.$ext"
                }
                Triple(sanitized.bytes, sanitized.mimeType, name)
            } else {
                Triple(bytes, mimeType, fileName)
            }
        val conn = URL("$API_BASE/attachments").openConnection() as HttpURLConnection
        conn.requestMethod = "POST"
        conn.connectTimeout = 15000
        conn.readTimeout = 30000
        conn.doOutput = true
        conn.setFixedLengthStreamingMode(sendBytes.size)
        conn.setRequestProperty("Content-Type", sendMime)
        conn.setRequestProperty("X-Platform", "android")
        conn.setRequestProperty("x-file-name", enc(sendName))
        conn.setRequestProperty("x-mime-type", sendMime)
        groupId?.let { conn.setRequestProperty("x-group-id", it) }
        recipientId?.let { conn.setRequestProperty("x-recipient-id", it) }
        loadToken(context)?.let { conn.setRequestProperty("Authorization", "Bearer $it") }
        conn.outputStream.use { it.write(sendBytes) }
        val status = conn.responseCode
        val text = (if (status in 200..299) conn.inputStream else conn.errorStream)
            ?.bufferedReader()?.readText() ?: "{}"
        val json = try { JSONObject(text) } catch (e: Exception) { JSONObject() }
        if (status !in 200..299) throw ApiException(json.optString("error", "unknown"), status)
        return parseAttachment(json.optJSONObject("attachment") ?: json)
            ?: throw ApiException("invalid_attachment", status)
    }

    /**
     * 첨부 다운로드: GET /attachments/:id를 인증 헤더로 받아
     * (바이트, 응답 MIME)을 돌려준다. 2MB를 넘으면 중단한다.
     * 백그라운드 스레드에서 호출할 것.
     */
    fun downloadAttachment(context: Context, attachmentId: String): Pair<ByteArray, String?> {
        val conn = URL("$API_BASE/attachments/${enc(attachmentId)}")
            .openConnection() as HttpURLConnection
        conn.requestMethod = "GET"
        conn.connectTimeout = 15000
        conn.readTimeout = 30000
        conn.setRequestProperty("X-Platform", "android")
        loadToken(context)?.let { conn.setRequestProperty("Authorization", "Bearer $it") }
        val status = conn.responseCode
        if (status !in 200..299) {
            val text = conn.errorStream?.bufferedReader()?.readText() ?: "{}"
            val json = try { JSONObject(text) } catch (e: Exception) { JSONObject() }
            throw ApiException(json.optString("error", "unknown"), status)
        }
        val mime = AttachmentLogic.normalizeMime(conn.contentType)
        val out = java.io.ByteArrayOutputStream()
        conn.inputStream.use { input ->
            val buffer = ByteArray(16 * 1024)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                out.write(buffer, 0, read)
                if (out.size() > AttachmentLogic.MAX_BYTES) {
                    throw ApiException("attachment_too_large", status)
                }
            }
        }
        return out.toByteArray() to mime
    }

    /**
     * 내 캐릭터 종류·색(프리셋)을 서버에 동기화한다.
     * 서버는 color에 #RRGGBB 문자열을 요구하므로 기본색(0)이면
     * 종류 기본 주색을 보낸다. 프리셋을 보내면 커스텀 적용은
     * 서버에서도 해제되니, 커스텀 적용 중에는 부르지 말 것.
     */
    fun updateMyCharacter(context: Context, variant: String, colorArgb: Int) {
        val color = if (colorArgb != 0) colorArgb else {
            PixelData.bodyChars[variant]?.let { PixelData.palette[it.main] }
                ?: 0xFFF3E5C8.toInt()
        }
        call(
            context, "/me/character", "PUT",
            JSONObject()
                .put("variant", variant)
                .put("color", CustomCharacterLogic.formatColorHex(color)),
        )
    }

    // ---------- 자체 캐릭터 공유 ----------
    //
    // 개인 사용(내 복사본·적용)은 심사 없음. 공유판 등록은
    // pending_review로 비노출 상태였다가 관리자 승인 뒤 공개된다.
    // 모든 메서드는 백그라운드 스레드에서 호출할 것.

    /** 캐릭터 본문 JSON 파싱. 계약에 안 맞으면 null(프리셋 폴백). */
    fun parseCustomArt(json: JSONObject?): CustomCharacterArt? {
        json ?: return null
        val name = json.optString("name").trim()
        val size = json.optInt("size", 0)
        val paletteJson = json.optJSONArray("palette") ?: return null
        val palette = (0 until paletteJson.length()).map { i ->
            CustomCharacterLogic.parseColorHex(paletteJson.optString(i))
                ?: return null
        }
        val pixels = json.optString("pixels")
        if (!CustomCharacterLogic.isValid(name, size, palette.size, pixels)) {
            return null
        }
        return CustomCharacterArt(name, size, palette, pixels)
    }

    /** 캐릭터 본문을 전송용 JSON으로. 안 쓰는 색은 걷어내서 보낸다. */
    fun customArtToJson(art: CustomCharacterArt): JSONObject {
        val (palette, pixels) =
            CustomCharacterLogic.normalizePalette(art.palette, art.pixels)
        val paletteJson = JSONArray()
        palette.forEach { paletteJson.put(CustomCharacterLogic.formatColorHex(it)) }
        return JSONObject()
            .put("name", art.name.trim())
            .put("size", art.size)
            .put("palette", paletteJson)
            .put("pixels", pixels)
    }

    /** 적용 중인 커스텀 캐릭터 JSON 파싱({source,id,...본문}). */
    fun parseAppliedCustom(json: JSONObject?): AppliedCustomCharacter? {
        json ?: return null
        val source = json.optString("source")
        if (source != "shared" && source != "mine") return null
        val id = json.optString("id").takeIf { it.isNotBlank() } ?: return null
        val art = parseCustomArt(json) ?: return null
        return AppliedCustomCharacter(source, id, art)
    }

    fun appliedCustomToJson(applied: AppliedCustomCharacter): JSONObject =
        customArtToJson(applied.art)
            .put("source", applied.source)
            .put("id", applied.id)

    private fun parseSharedCharacter(json: JSONObject): SharedCharacter? {
        val id = json.optString("id").takeIf { it.isNotBlank() } ?: return null
        val art = parseCustomArt(json) ?: return null
        val author = json.optJSONObject("author")
        return SharedCharacter(
            id = id,
            art = art,
            authorId = author?.optString("id") ?: "",
            authorName = author?.optString("name")?.takeIf { it.isNotBlank() }
                ?: "이름 없음",
            mine = json.optBoolean("mine", false),
            likeCount = json.optInt("likeCount", 0).coerceAtLeast(0),
            favoriteCount = json.optInt("favoriteCount", 0).coerceAtLeast(0),
            // 구 서버 응답에는 없을 수 있어 0으로 폴백한다.
            shareCount = json.optInt("shareCount", 0).coerceAtLeast(0),
            liked = json.optBoolean("liked", false),
            favorited = json.optBoolean("favorited", false),
            rank = if (json.isNull("rank")) null
                else json.optInt("rank", 0).takeIf { it in 1..10 },
            status = json.optString("status").takeIf { it.isNotBlank() },
            moderationNote = if (json.isNull("moderationNote")) null
                else json.optString("moderationNote").takeIf { it.isNotBlank() },
            openReportCount = json.optInt("openReportCount", 0).coerceAtLeast(0),
            createdAtMs = GroupLogic.normalizeEventTimeMs(json.optLong("createdAt", 0L)),
        )
    }

    private fun parseMyCustomCharacter(json: JSONObject): MyCustomCharacter? {
        val id = json.optString("id").takeIf { it.isNotBlank() } ?: return null
        val art = parseCustomArt(json) ?: return null
        return MyCustomCharacter(
            id = id,
            art = art,
            sourceSharedCharacterId =
                if (json.isNull("sourceSharedCharacterId")) null
                else json.optString("sourceSharedCharacterId")
                    .takeIf { it.isNotBlank() },
            applied = json.optBoolean("applied", false),
            updatedAtMs = GroupLogic.normalizeEventTimeMs(json.optLong("updatedAt", 0L)),
        )
    }

    private fun parseSharedList(json: JSONObject, key: String): List<SharedCharacter> {
        val arr = json.optJSONArray(key) ?: JSONArray()
        return (0 until arr.length()).mapNotNull { i ->
            arr.optJSONObject(i)?.let { parseSharedCharacter(it) }
        }
    }

    /**
     * 공유판 등록. 등록 직후에는 심사 대기라 목록에 안 보인다.
     * 같은 그림을 다시 올리면 서버가 기존 행을 돌려준다.
     */
    fun createSharedCharacter(
        context: Context,
        art: CustomCharacterArt,
    ): SharedCharacter {
        val json = call(context, "/shared-characters", "POST", customArtToJson(art))
        return json.optJSONObject("character")?.let { parseSharedCharacter(it) }
            ?: throw ApiException("invalid_character")
    }

    /**
     * 공유판 목록 + 랭킹 상위 10위. sort는 latest|likes.
     * 랭킹 정렬은 서버가 좋아요 수 → 공유 수 → 먼저 기록 도달 순으로 한다.
     */
    fun sharedCharacters(
        context: Context,
        sort: String,
        offset: Int = 0,
        limit: Int = 30,
    ): Triple<List<SharedCharacter>, List<SharedCharacter>, Int?> {
        val safeSort = if (sort == "likes") "likes" else "latest"
        val json = call(
            context,
            "/shared-characters?sort=$safeSort&limit=${limit.coerceIn(1, 50)}" +
                "&offset=${offset.coerceAtLeast(0)}",
        )
        val nextOffset = if (json.isNull("nextOffset")) null
            else json.optInt("nextOffset", -1).takeIf { it >= 0 }
        return Triple(
            parseSharedList(json, "characters"),
            parseSharedList(json, "ranking"),
            nextOffset,
        )
    }

    /** 내가 등록한 공유 캐릭터(심사 대기·거절·숨김 포함). */
    fun mySharedCharacters(context: Context): List<SharedCharacter> {
        val json = call(context, "/me/shared-characters")
        return parseSharedList(json, "characters")
    }

    /** 즐겨찾기한 공유 캐릭터 목록. */
    fun favoriteCharacters(
        context: Context,
        offset: Int = 0,
        limit: Int = 50,
    ): Pair<List<SharedCharacter>, Int?> {
        val json = call(
            context,
            "/me/favorite-characters?limit=${limit.coerceIn(1, 50)}" +
                "&offset=${offset.coerceAtLeast(0)}",
        )
        val nextOffset = if (json.isNull("nextOffset")) null
            else json.optInt("nextOffset", -1).takeIf { it >= 0 }
        return parseSharedList(json, "characters") to nextOffset
    }

    /** 좋아요 토글. (눌린 상태, 좋아요 수)를 돌려준다. */
    fun toggleSharedLike(context: Context, characterId: String): Pair<Boolean, Int> {
        val json = call(
            context, "/shared-characters/${enc(characterId)}/like",
            "POST", JSONObject(),
        )
        return json.optBoolean("liked", false) to
            json.optInt("likeCount", 0).coerceAtLeast(0)
    }

    /** 즐겨찾기 토글. (눌린 상태, 즐겨찾기 수)를 돌려준다. */
    fun toggleSharedFavorite(
        context: Context,
        characterId: String,
    ): Pair<Boolean, Int> {
        val json = call(
            context, "/shared-characters/${enc(characterId)}/favorite",
            "POST", JSONObject(),
        )
        return json.optBoolean("favorited", false) to
            json.optInt("favoriteCount", 0).coerceAtLeast(0)
    }

    /** 신고. 이미 신고했으면 서버가 alreadyReported로 답한다. */
    fun reportSharedCharacter(context: Context, characterId: String, reason: String) {
        call(
            context, "/shared-characters/${enc(characterId)}/report",
            "POST", JSONObject().put("reason", reason.take(200)),
        )
    }

    /** 내가 등록한 공유 캐릭터 삭제(적용 중인 사람들도 프리셋으로 돌아간다). */
    fun deleteSharedCharacter(context: Context, characterId: String) {
        call(context, "/shared-characters/${enc(characterId)}", "DELETE")
    }

    /** 내 복사본 목록. */
    fun myCustomCharacters(context: Context): List<MyCustomCharacter> {
        val json = call(context, "/me/custom-characters")
        val arr = json.optJSONArray("characters") ?: JSONArray()
        return (0 until arr.length()).mapNotNull { i ->
            arr.optJSONObject(i)?.let { parseMyCustomCharacter(it) }
        }
    }

    /**
     * 내 복사본 저장. 공유 캐릭터를 수정한 결과는 원본을 건드리지 않고
     * 여기로만 저장한다. [sourceSharedCharacterId]는 출처 표시용이다.
     */
    fun createMyCustomCharacter(
        context: Context,
        art: CustomCharacterArt,
        sourceSharedCharacterId: String? = null,
        apply: Boolean = false,
    ): MyCustomCharacter {
        val body = customArtToJson(art).put("apply", apply)
        if (sourceSharedCharacterId != null) {
            body.put("sourceSharedCharacterId", sourceSharedCharacterId)
        }
        val json = call(context, "/me/custom-characters", "POST", body)
        return json.optJSONObject("character")?.let { parseMyCustomCharacter(it) }
            ?: throw ApiException("invalid_character")
    }

    /** 내 복사본 수정. 적용 중이면 그룹에도 바로 반영된다. */
    fun updateMyCustomCharacter(
        context: Context,
        characterId: String,
        art: CustomCharacterArt,
    ): MyCustomCharacter {
        val json = call(
            context, "/me/custom-characters/${enc(characterId)}",
            "PUT", customArtToJson(art),
        )
        return json.optJSONObject("character")?.let { parseMyCustomCharacter(it) }
            ?: throw ApiException("invalid_character")
    }

    /** 내 복사본 삭제. 적용 중이었으면 프리셋으로 돌아간다. */
    fun deleteMyCustomCharacter(context: Context, characterId: String) {
        call(context, "/me/custom-characters/${enc(characterId)}", "DELETE")
    }

    /**
     * 커스텀 캐릭터를 내 캐릭터로 적용한다.
     * source는 "shared"(공개된 공유 캐릭터) 또는 "mine"(내 복사본).
     * 숨김·삭제된 공유 캐릭터는 404가 된다.
     */
    fun applyCustomCharacter(
        context: Context,
        source: String,
        characterId: String,
    ): AppliedCustomCharacter {
        val json = call(
            context, "/me/character", "PUT",
            JSONObject().put(
                "custom",
                JSONObject().put("source", source).put("id", characterId),
            ),
        )
        val custom = json.optJSONObject("character")?.optJSONObject("custom")
        return parseAppliedCustom(custom)
            ?: throw ApiException("invalid_character")
    }

    fun errorMessage(code: String): String = when (code) {
        "invalid_input" -> "입력값을 확인해 주세요. 비밀번호는 8자 이상이에요."
        "signup_consent_required" ->
            "이용약관과 개인정보처리방침 필수 동의에 체크해 주세요."
        "email_taken" -> "이미 가입된 이메일이에요. 로그인해 주세요."
        "invalid_credentials" -> "이메일이나 비밀번호가 맞지 않아요."
        "login_locked" -> "로그인 시도가 많아 잠시 잠겼어요. 15분 뒤에 다시 해주세요."
        "join_locked" -> "그룹코드 입력이 여러 번 틀려 잠시 잠겼어요. 15분 뒤에 다시 해주세요."
        "account_suspended" -> "정지된 계정이에요."
        "provider_not_configured" -> "아직 준비 중인 로그인 방식이에요."
        "confirm_required" -> "삭제 확인이 필요해요. 다시 시도해 주세요."
        "invalid_recovery_code" -> "복구 코드가 맞지 않아요."
        "mail_not_configured" ->
            "메일 발송이 아직 준비 중이에요. 복구 코드로 재설정해 주세요."
        "mail_send_failed" ->
            "메일 발송에 실패했어요. 잠시 후 다시 보내기를 눌러 주세요. " +
                "계속 안 오면 스팸함을 확인하거나, 복구 코드로 비밀번호를 재설정할 수 있어요."
        "unauthorized", "invalid_token", "session_expired" ->
            "로그인이 만료됐어요. 다시 로그인해 주세요."
        "group_full", "capacity_exceeded", "group_capacity_exceeded" ->
            "그룹 정원이 가득 찼어요. 그룹은 본인 포함 최대 ${GroupLogic.CAPACITY}명이에요."
        "already_member" -> "이미 이 그룹에 들어와 있어요."
        "invite_invalid", "invalid_invite", "invite_not_found" ->
            "그룹코드가 맞지 않아요. 코드를 다시 확인해 주세요."
        "visible_limit", "visibility_limit", "too_many_visible_groups",
        "visible_group_limit", "max_visible_groups" ->
            "표시 그룹은 최대 2개까지예요. 다른 그룹 표시를 먼저 꺼 주세요."
        "not_owner", "owner_only" -> "방장만 할 수 있는 일이에요."
        "not_member" -> "이 그룹의 멤버가 아니에요."
        "not_found", "group_not_found" -> "그룹을 찾지 못했어요. 목록을 새로고침해 주세요."
        "forbidden" -> "권한이 없어요."
        "rate_limited" -> "너무 자주 보냈어요. 잠시 뒤에 다시 해주세요."
        "blocked" -> "차단 관계라 보낼 수 없어요."
        "invalid_name", "invalid_display_name", "name_forbidden",
        "forbidden_name" -> "쓸 수 없는 닉네임이에요. 다른 닉네임을 써 주세요."
        "attachment_too_large", "file_too_large", "payload_too_large" ->
            "파일은 2MB까지 보낼 수 있어요."
        "unsupported_file_type", "invalid_file_type", "unsupported_media_type" ->
            "사진, 영상, PDF, txt 파일만 보낼 수 있어요."
        "attachment_not_found" -> "파일을 찾지 못했어요. 만료됐을 수 있어요."
        "invalid_attachment" -> "파일을 보내지 못했어요. 다시 해주세요."
        "daily_character_limit" ->
            "공유판 등록은 하루 5개까지예요. 내일 다시 올려 주세요."
        "character_limit" ->
            "캐릭터를 더 저장할 수 없어요. 안 쓰는 캐릭터를 지워 주세요."
        "favorite_limit" -> "즐겨찾기가 가득 찼어요. 안 쓰는 즐겨찾기를 풀어 주세요."
        "source_not_found" -> "원본 캐릭터를 찾지 못했어요. 숨겨졌거나 지워졌을 수 있어요."
        "invalid_character" -> "캐릭터를 저장하지 못했어요. 이름과 그림을 확인해 주세요."
        "self" -> "내 캐릭터는 신고할 수 없어요. 삭제나 수정으로 해결해 주세요."
        else -> "문제가 생겼어요. 잠시 뒤에 다시 해주세요."
    }
}
