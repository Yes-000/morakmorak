package com.morakmorak.overlay

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.text.InputType
import android.text.Layout
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView

/**
 * 로그인/회원가입/비밀번호 찾기 폼. 앱 프로필 탭과 오버레이 패널이
 * 같은 폼을 쓴다(패널에서도 앱으로 보내지 않고 여기서 완결한다).
 *
 * - 로그인: 이메일+비밀번호만. 닉네임 칸은 회원가입 때만 보인다.
 * - 비밀번호 찾기: 복구 코드 재설정 + (메일 연동 시) 재설정 링크 메일.
 * - 소셜: 카카오/Google 공식 형태 버튼([socialLoginButton]).
 * - 가입 필수 동의: 이용약관·개인정보처리방침을 모두 체크해야 신규
 *   가입(이메일/소셜)을 진행할 수 있다. 선택 동의와 분리한다.
 */
internal class AccountForm(
    private val context: Context,
    initialRegister: Boolean = false,
    initialEmail: String = "",
    initialNickname: String = "",
    private val onDraft: (register: Boolean, email: String, nickname: String) -> Unit =
        { _, _, _ -> },
    private val toast: (String) -> Unit,
    private val onSocialLogin: (provider: String) -> Unit,
    private val onLoggedIn: (user: Auth.User, recoveryCode: String?) -> Unit,
) {
    enum class Mode { LOGIN, REGISTER, RESET }

    var mode: Mode = if (initialRegister) Mode.REGISTER else Mode.LOGIN
        private set

    val root: LinearLayout = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        clipChildren = true
        clipToPadding = true
    }

    private var busy = false
    private var providers: Auth.Providers? = null

    private val loginChip = chip("로그인") { setMode(Mode.LOGIN) }
    private val registerChip = chip("회원가입") { setMode(Mode.REGISTER) }

    private val nicknameEdit = input("닉네임 (1~20자)", initialNickname).apply {
        setAutofillHints(View.AUTOFILL_HINT_USERNAME)
    }
    private val emailEdit = input("이메일", initialEmail).apply {
        inputType = InputType.TYPE_CLASS_TEXT or
            InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS
        setAutofillHints(View.AUTOFILL_HINT_EMAIL_ADDRESS)
    }
    private val passwordEdit = input("비밀번호 (8자 이상)", "").apply {
        inputType = InputType.TYPE_CLASS_TEXT or
            InputType.TYPE_TEXT_VARIATION_PASSWORD
        setAutofillHints(View.AUTOFILL_HINT_PASSWORD)
    }
    private val recoveryEdit = input("복구 코드", "")
    private val newPasswordEdit = input("새 비밀번호 (8자 이상)", "").apply {
        inputType = InputType.TYPE_CLASS_TEXT or
            InputType.TYPE_TEXT_VARIATION_PASSWORD
        setAutofillHints(View.AUTOFILL_HINT_PASSWORD)
    }

    private val termsCheck = CheckBox(context).apply {
        text = "(필수) 이용약관에 동의합니다"
        textSize = 14f
        setTextColor(UiTheme.TEXT)
        minHeight = context.dp(48)
        setSingleLine(false)
        ellipsize = null
        setOnCheckedChangeListener { _, _ -> paint() }
    }
    private val privacyCheck = CheckBox(context).apply {
        text = "(필수) 개인정보처리방침에 동의합니다"
        textSize = 14f
        setTextColor(UiTheme.TEXT)
        minHeight = context.dp(48)
        setSingleLine(false)
        ellipsize = null
        setOnCheckedChangeListener { _, _ -> paint() }
    }
    private val consentBox = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        clipChildren = true
        clipToPadding = true
    }

    private fun consentAgreed(): Boolean =
        AccountLogic.canSignup(termsCheck.isChecked, privacyCheck.isChecked)

    private val submitBtn = Button(context).apply {
        setOnClickListener { submit() }
    }
    private val forgotBtn = Button(context).apply {
        text = "비밀번호를 잊었어요"
        setOnClickListener { setMode(Mode.RESET) }
    }
    private val mailResetBtn = Button(context).apply {
        text = "재설정 링크 메일로 받기"
        setOnClickListener { requestResetMail() }
    }
    private val backToLoginBtn = Button(context).apply {
        text = "로그인으로 돌아가기"
        setOnClickListener { setMode(Mode.LOGIN) }
    }
    private val hintText = TextView(context).apply {
        textSize = 12.5f
        setTextColor(UiTheme.MUTED)
        setLineSpacing(0f, 1.35f)
        setSingleLine(false)
        ellipsize = null
        breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
        setPadding(0, context.dp(8), 0, 0)
    }
    private val dividerText = TextView(context).apply {
        text = "또는"
        textSize = 12f
        gravity = Gravity.CENTER
        setTextColor(UiTheme.MUTED)
        setPadding(0, context.dp(14), 0, context.dp(4))
    }
    private val socialBox = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        clipChildren = true
        clipToPadding = true
    }
    private val recoveryNotice = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        visibility = View.GONE
        setPadding(context.dp(12), context.dp(10), context.dp(12), context.dp(10))
        with(UiTheme) { asCard(UiTheme.CARD_LAVENDER, radiusDp = 14, elevationDp = 2f) }
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { setMargins(0, context.dp(12), 0, 0) }
    }
    private val recoveryNoticeText = TextView(context).apply {
        textSize = 13.5f
        setTextColor(UiTheme.TEXT)
        setLineSpacing(0f, 1.35f)
        setSingleLine(false)
        ellipsize = null
        breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
        setTextIsSelectable(true)
    }

    init {
        val segmentRow = ChipFlowLayout(context)
        segmentRow.addView(loginChip)
        segmentRow.addView(registerChip)
        root.addView(segmentRow)
        root.addView(nicknameEdit)
        root.addView(emailEdit)
        root.addView(passwordEdit)
        root.addView(recoveryEdit)
        root.addView(newPasswordEdit)
        consentBox.addView(TextView(context).apply {
            text = "신규 가입 시 필수 동의예요. 이미 계정이 있으면 " +
                "로그인에 동의 기록을 새로 만들지 않아요."
            textSize = 12.5f
            setTextColor(UiTheme.MUTED)
            setLineSpacing(0f, 1.35f)
            setSingleLine(false)
            ellipsize = null
            breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
            setPadding(0, context.dp(8), 0, 0)
        })
        consentBox.addView(consentRow(termsCheck, "이용약관 보기", AccountLogic.TERMS_URL))
        consentBox.addView(
            consentRow(privacyCheck, "개인정보처리방침 보기", AccountLogic.PRIVACY_URL),
        )
        root.addView(consentBox)
        context.stylePrimary(submitBtn)
        submitBtn.layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { setMargins(0, context.dp(12), 0, 0) }
        root.addView(submitBtn)
        context.styleSoft(forgotBtn)
        forgotBtn.layoutParams = wrapParams(top = 8)
        root.addView(forgotBtn)
        context.styleSoft(mailResetBtn)
        mailResetBtn.layoutParams = wrapParams(top = 8)
        root.addView(mailResetBtn)
        context.styleSoft(backToLoginBtn)
        backToLoginBtn.layoutParams = wrapParams(top = 8)
        root.addView(backToLoginBtn)
        root.addView(hintText)
        root.addView(dividerText)
        root.addView(socialBox)
        recoveryNotice.addView(recoveryNoticeText)
        val copyBtn = Button(context).apply {
            text = "복구 코드 복사"
            setOnClickListener {
                val code = recoveryNotice.tag as? String ?: return@setOnClickListener
                context.getSystemService(ClipboardManager::class.java)
                    .setPrimaryClip(ClipData.newPlainText("UnM 복구 코드", code))
                toast("복구 코드를 복사했어요")
            }
        }
        context.styleSoft(copyBtn)
        copyBtn.layoutParams = wrapParams(top = 8)
        recoveryNotice.addView(copyBtn)
        root.addView(recoveryNotice)
        root.addView(TextView(context).apply {
            text = "소셜 로그인은 닉네임만 받아요."
            textSize = 12f
            gravity = Gravity.CENTER
            setTextColor(UiTheme.MUTED)
            setSingleLine(false)
            ellipsize = null
            breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
            setPadding(0, context.dp(10), 0, 0)
        })
        listOf(nicknameEdit, emailEdit).forEach { edit ->
            edit.addTextChangedListener(SimpleTextWatcher { notifyDraft() })
        }
        paint()
        loadProviders()
    }

    /** 필수 동의 한 줄: 체크박스 + 문서 열람 버튼. */
    private fun consentRow(check: CheckBox, linkText: String, url: String): LinearLayout {
        val row = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            clipChildren = true
            clipToPadding = true
        }
        row.addView(
            check,
            LinearLayout.LayoutParams(
                0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f,
            ),
        )
        val linkBtn = Button(context).apply {
            text = linkText
            setOnClickListener { openLegalUrl(context, url, toast) }
        }
        context.styleSoft(linkBtn)
        row.addView(linkBtn)
        return row
    }

    private fun wrapParams(top: Int) = LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.WRAP_CONTENT,
        LinearLayout.LayoutParams.WRAP_CONTENT,
    ).apply { setMargins(0, context.dp(top), 0, 0) }

    private fun chip(text: String, onClick: () -> Unit): Button =
        Button(context).apply {
            this.text = text
            setOnClickListener { onClick() }
        }

    private fun input(hint: String, initial: String): EditText =
        EditText(context).apply {
            this.hint = hint
            setText(initial)
            setSingleLine(true)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(0, context.dp(4), 0, context.dp(4)) }
            context.styleInput(this)
        }

    private fun notifyDraft() {
        onDraft(
            mode == Mode.REGISTER,
            emailEdit.text.toString(),
            nicknameEdit.text.toString(),
        )
    }

    fun setMode(next: Mode) {
        mode = next
        notifyDraft()
        paint()
    }

    fun setRegister(register: Boolean) =
        setMode(if (register) Mode.REGISTER else Mode.LOGIN)

    /** 맨 아래 로그인/회원가입 버튼에서 폼으로 올 때 포커스할 칸. */
    fun focusFirst() {
        val target = if (mode == Mode.REGISTER) nicknameEdit else emailEdit
        target.requestFocus()
        target.setSelection(target.text.length)
    }

    private fun loadProviders() {
        Thread {
            val loaded = runCatching { Auth.providers(context) }.getOrNull()
            root.post {
                providers = loaded
                paint()
            }
        }.start()
    }

    private fun paint() {
        context.styleChip(loginChip, mode == Mode.LOGIN)
        context.styleChip(registerChip, mode == Mode.REGISTER)
        nicknameEdit.visibility =
            if (mode == Mode.REGISTER) View.VISIBLE else View.GONE
        passwordEdit.visibility =
            if (mode == Mode.RESET) View.GONE else View.VISIBLE
        recoveryEdit.visibility =
            if (mode == Mode.RESET) View.VISIBLE else View.GONE
        newPasswordEdit.visibility =
            if (mode == Mode.RESET) View.VISIBLE else View.GONE
        consentBox.visibility =
            if (mode == Mode.RESET) View.GONE else View.VISIBLE
        submitBtn.text = when {
            busy && mode == Mode.LOGIN -> "로그인 중"
            busy && mode == Mode.REGISTER -> "가입 중"
            busy -> "재설정 중"
            mode == Mode.LOGIN -> "로그인"
            mode == Mode.REGISTER -> "회원가입"
            else -> "비밀번호 재설정"
        }
        val submitEnabled = !busy &&
            (mode != Mode.REGISTER || consentAgreed())
        submitBtn.isEnabled = submitEnabled
        submitBtn.alpha = if (submitEnabled) 1f else 0.55f
        forgotBtn.visibility =
            if (mode == Mode.LOGIN) View.VISIBLE else View.GONE
        mailResetBtn.visibility =
            if (mode == Mode.RESET && providers?.emailMail == true) {
                View.VISIBLE
            } else View.GONE
        mailResetBtn.isEnabled = !busy
        backToLoginBtn.visibility =
            if (mode == Mode.RESET) View.VISIBLE else View.GONE
        hintText.text = when (mode) {
            Mode.REGISTER ->
                if (providers?.emailMail == true) {
                    "가입하면 이메일 인증 메일을 보내요. 비밀번호를 잊으면 " +
                        "메일 링크나 복구 코드로 재설정할 수 있어요."
                } else {
                    "가입 직후 보여주는 복구 코드를 꼭 보관해 주세요. " +
                        "비밀번호를 잊으면 복구 코드로 재설정해요."
                }
            Mode.RESET ->
                if (providers?.emailMail == true) {
                    "가입할 때 받은 복구 코드로 바로 재설정하거나, " +
                        "재설정 링크를 메일로 받을 수 있어요."
                } else {
                    "가입할 때 받은 복구 코드로 재설정해 주세요. " +
                        "재설정 메일은 아직 준비 중이에요."
                }
            Mode.LOGIN -> ""
        }
        hintText.visibility =
            if (hintText.text.isNullOrBlank()) View.GONE else View.VISIBLE
        val showSocial = mode != Mode.RESET
        dividerText.visibility = if (showSocial) View.VISIBLE else View.GONE
        socialBox.visibility = if (showSocial) View.VISIBLE else View.GONE
        socialBox.removeAllViews()
        if (showSocial) {
            socialBox.addView(
                context.socialLoginButton("kakao", providers?.kakao == true) {
                    startSocialLogin("kakao")
                },
            )
            socialBox.addView(
                context.socialLoginButton("google", providers?.google == true) {
                    startSocialLogin("google")
                },
            )
        }
    }

    /** 소셜 신규 가입도 필수 동의를 모두 체크한 경우에만 시작한다. */
    private fun startSocialLogin(provider: String) {
        if (!consentAgreed()) {
            toast("이용약관과 개인정보처리방침 필수 동의에 체크해 주세요")
            return
        }
        onSocialLogin(provider)
    }

    private fun setBusy(value: Boolean) {
        busy = value
        paint()
    }

    private fun showRecoveryCode(code: String, message: String) {
        recoveryNotice.tag = code
        recoveryNoticeText.text =
            "$message\n복구 코드: $code\n비밀번호를 잊었을 때 필요해요. 안전한 곳에 보관해 주세요."
        recoveryNotice.visibility = View.VISIBLE
    }

    private fun submit() {
        if (busy) return
        val email = emailEdit.text.toString().trim()
        if (email.isBlank()) {
            toast("이메일을 입력해 주세요")
            emailEdit.requestFocus()
            return
        }
        when (mode) {
            Mode.LOGIN -> {
                val password = passwordEdit.text.toString()
                if (password.isBlank()) {
                    toast("비밀번호를 입력해 주세요")
                    passwordEdit.requestFocus()
                    return
                }
                setBusy(true)
                Thread {
                    try {
                        val user = Auth.login(context, email, password)
                        root.post {
                            setBusy(false)
                            passwordEdit.text.clear()
                            onLoggedIn(user, null)
                        }
                    } catch (e: Exception) {
                        root.post {
                            setBusy(false)
                            toast(errorText(e))
                        }
                    }
                }.start()
            }
            Mode.REGISTER -> {
                if (!consentAgreed()) {
                    toast("이용약관과 개인정보처리방침 필수 동의에 체크해 주세요")
                    return
                }
                val checked = NicknameLogic.validate(nicknameEdit.text.toString())
                if (!checked.ok) {
                    toast(NicknameLogic.errorMessage(checked.error!!))
                    nicknameEdit.requestFocus()
                    return
                }
                val password = passwordEdit.text.toString()
                if (password.length < 8) {
                    toast("비밀번호는 8자 이상으로 정해 주세요")
                    passwordEdit.requestFocus()
                    return
                }
                setBusy(true)
                Thread {
                    try {
                        val user = Auth.register(
                            context, email, password, checked.name!!,
                            termsCheck.isChecked, privacyCheck.isChecked,
                        )
                        val code = Auth.lastRecoveryCode
                        Auth.lastRecoveryCode = null
                        val mailMessage = Auth.lastMailMessage
                        Auth.lastMailMessage = null
                        root.post {
                            setBusy(false)
                            passwordEdit.text.clear()
                            // 인증 메일 발송 실패를 가입 직후 바로 알려준다.
                            if (mailMessage != null) toast(mailMessage)
                            onLoggedIn(user, code)
                        }
                    } catch (e: Exception) {
                        root.post {
                            setBusy(false)
                            toast(errorText(e))
                        }
                    }
                }.start()
            }
            Mode.RESET -> {
                val code = recoveryEdit.text.toString().trim()
                if (code.isBlank()) {
                    toast("복구 코드를 입력해 주세요")
                    recoveryEdit.requestFocus()
                    return
                }
                val newPassword = newPasswordEdit.text.toString()
                if (newPassword.length < 8) {
                    toast("새 비밀번호는 8자 이상으로 정해 주세요")
                    newPasswordEdit.requestFocus()
                    return
                }
                setBusy(true)
                Thread {
                    try {
                        val newCode = Auth.resetPassword(
                            context, email, code, newPassword,
                        )
                        root.post {
                            setBusy(false)
                            recoveryEdit.text.clear()
                            newPasswordEdit.text.clear()
                            setMode(Mode.LOGIN)
                            if (newCode != null) {
                                showRecoveryCode(
                                    newCode,
                                    "비밀번호를 바꿨어요. 새 복구 코드를 보관해 주세요.",
                                )
                            }
                            toast("비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요")
                        }
                    } catch (e: Exception) {
                        root.post {
                            setBusy(false)
                            toast(errorText(e))
                        }
                    }
                }.start()
            }
        }
    }

    private fun requestResetMail() {
        if (busy) return
        val email = emailEdit.text.toString().trim()
        if (email.isBlank()) {
            toast("이메일을 먼저 입력해 주세요")
            emailEdit.requestFocus()
            return
        }
        setBusy(true)
        Thread {
            try {
                val message = Auth.requestPasswordResetMail(context, email)
                root.post {
                    setBusy(false)
                    toast(message
                        ?: "가입된 이메일이면 재설정 링크를 보냈어요. 메일함을 확인해 주세요")
                }
            } catch (e: Exception) {
                root.post {
                    setBusy(false)
                    toast(errorText(e))
                }
            }
        }.start()
    }

    private fun errorText(e: Exception): String =
        if (e is Auth.ApiException) e.serverMessage ?: Auth.errorMessage(e.code)
        else "네트워크 문제가 생겼어요"
}

/** 약관·처리방침 문서를 기본 브라우저로 연다(오버레이 서비스에서도 호출). */
internal fun openLegalUrl(context: Context, url: String, toast: (String) -> Unit) {
    runCatching {
        context.startActivity(
            Intent(Intent.ACTION_VIEW, Uri.parse(url))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
    }.onFailure { toast("링크를 열지 못했어요") }
}

/**
 * 설정/계정 영역 약관 링크 줄. 로그인 여부와 무관하게 항상 보여준다.
 * 앱(MainActivity)과 오버레이 패널(OverlayService)이 같은 줄을 쓴다.
 */
internal fun legalLinksRow(context: Context, toast: (String) -> Unit): ChipFlowLayout {
    val row = ChipFlowLayout(context)
    val privacyBtn = Button(context).apply {
        text = "개인정보처리방침"
        setOnClickListener { openLegalUrl(context, AccountLogic.PRIVACY_URL, toast) }
    }
    context.styleSoft(privacyBtn)
    row.addView(privacyBtn)
    val termsBtn = Button(context).apply {
        text = "이용약관"
        setOnClickListener { openLegalUrl(context, AccountLogic.TERMS_URL, toast) }
    }
    context.styleSoft(termsBtn)
    row.addView(termsBtn)
    return row
}

/** 텍스트 변경 콜백만 쓰는 간단한 TextWatcher. */
internal class SimpleTextWatcher(
    private val onChanged: () -> Unit,
) : android.text.TextWatcher {
    override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
    override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {
        onChanged()
    }
    override fun afterTextChanged(s: android.text.Editable?) {}
}
