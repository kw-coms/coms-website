package com.coms.backend.controller;

import com.coms.backend.dto.AuthResponse;
import com.coms.backend.dto.LoginRequest;
import com.coms.backend.dto.SignupRequest;
import com.coms.backend.dto.SignupStartResponse;
import com.coms.backend.security.JwtTokenProvider;
import com.coms.backend.security.ClientIpResolver;
import com.coms.backend.service.AuthService;
import com.coms.backend.service.PendingSignupService;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class AuthControllerCookieTest {
    private final AuthService authService = mock(AuthService.class);
    private final PendingSignupService pendingSignupService = mock(PendingSignupService.class);
    private final JwtTokenProvider jwtTokenProvider = mock(JwtTokenProvider.class);
    private final com.coms.backend.service.RefreshSessionService refreshSessionService =
            mock(com.coms.backend.service.RefreshSessionService.class);
    private final ClientIpResolver clientIpResolver = new ClientIpResolver("127.0.0.1");
    private final AuthController controller = new AuthController(authService, pendingSignupService, jwtTokenProvider, mock(com.coms.backend.service.AdminService.class), refreshSessionService, clientIpResolver, true, "Lax");

    @Test
    void signupStartsPendingLifecycleWithoutIssuingCookies() {
        SignupRequest request = new SignupRequest(
                "2026123456", "홍길동", null, null, "new@example.com", "Password1!",
                "컴퓨터공학과", "60", "01012345678", "열심히 하겠습니다.", "웹", "CURRENT");
        when(pendingSignupService.start(org.mockito.ArgumentMatchers.eq(request), org.mockito.ArgumentMatchers.anyString()))
                .thenReturn(new SignupStartResponse("2026123456", "홍길동", "회원가입 신청이 완료되었습니다.", "attempt-token"));

        var response = controller.signup(request, new MockHttpServletRequest());

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.ACCEPTED);
        assertThat(response.getBody())
                .isEqualTo(new SignupStartResponse("2026123456", "홍길동", "회원가입 신청이 완료되었습니다.", "attempt-token"));
        assertThat(response.getHeaders().get(HttpHeaders.SET_COOKIE)).isNullOrEmpty();
    }

    @Test
    void regularLoginUsesSessionCookies() {
        when(authService.login(org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any()))
                .thenReturn(new AuthResponse("access", "2026123456", "홍길동", "ok", "refresh"));
        MockHttpServletResponse response = new MockHttpServletResponse();

        controller.login(new LoginRequest("2026123456", "Password1!", false), new MockHttpServletRequest(), response);

        List<String> cookies = response.getHeaders(HttpHeaders.SET_COOKIE);
        assertThat(cookies).allSatisfy(cookie -> assertThat(cookie).doesNotContain("Max-Age"));
        assertThat(cookies).allSatisfy(cookie -> assertThat(cookie).contains("SameSite=Lax"));
        assertThat(cookies).anySatisfy(cookie -> assertThat(cookie).contains("comsSession=1", "Path=/").doesNotContain("HttpOnly"));
    }

    @Test
    void rememberedLoginPersistsOnlyRefreshCookie() {
        when(authService.login(org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any()))
                .thenReturn(new AuthResponse("access", "2026123456", "홍길동", "ok", "refresh"));
        MockHttpServletResponse response = new MockHttpServletResponse();

        controller.login(new LoginRequest("2026123456", "Password1!", true), new MockHttpServletRequest(), response);

        List<String> cookies = response.getHeaders(HttpHeaders.SET_COOKIE);
        assertThat(cookies).anySatisfy(cookie -> assertThat(cookie).contains("refreshToken=refresh", "Max-Age=2592000"));
        assertThat(cookies).anySatisfy(cookie -> assertThat(cookie).contains("token=access").doesNotContain("Max-Age"));
        assertThat(cookies).anySatisfy(cookie -> assertThat(cookie).contains("comsSession=1", "Max-Age=2592000").doesNotContain("HttpOnly"));
    }

    @Test
    void sameSiteNoneIsHonoredWhenSecure() {
        AuthController noneController = new AuthController(authService, pendingSignupService, jwtTokenProvider, mock(com.coms.backend.service.AdminService.class), refreshSessionService, clientIpResolver, true, "None");
        when(authService.login(org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any()))
                .thenReturn(new AuthResponse("access", "2026123456", "홍길동", "ok", "refresh", "device"));
        MockHttpServletResponse response = new MockHttpServletResponse();

        noneController.login(new LoginRequest("2026123456", "Password1!", false), new MockHttpServletRequest(), response);

        List<String> cookies = response.getHeaders(HttpHeaders.SET_COOKIE);
        assertThat(cookies).allSatisfy(cookie -> assertThat(cookie).contains("SameSite=None").contains("Secure"));
        // The device cookie follows the same Secure/SameSite settings as the session cookies.
        assertThat(cookies).anySatisfy(cookie -> assertThat(cookie).contains("comsDevice=device", "HttpOnly"));
    }

    @Test
    void sameSiteNoneWithoutSecureDegradesToLax() {
        AuthController unsafeNone = new AuthController(authService, pendingSignupService, jwtTokenProvider, mock(com.coms.backend.service.AdminService.class), refreshSessionService, clientIpResolver, false, "None");
        when(authService.login(org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any()))
                .thenReturn(new AuthResponse("access", "2026123456", "홍길동", "ok", "refresh"));
        MockHttpServletResponse response = new MockHttpServletResponse();

        unsafeNone.login(new LoginRequest("2026123456", "Password1!", false), new MockHttpServletRequest(), response);

        List<String> cookies = response.getHeaders(HttpHeaders.SET_COOKIE);
        assertThat(cookies).allSatisfy(cookie -> assertThat(cookie).contains("SameSite=Lax"));
    }

    @Test
    void unknownSameSiteFallsBackToLax() {
        AuthController bogus = new AuthController(authService, pendingSignupService, jwtTokenProvider, mock(com.coms.backend.service.AdminService.class), refreshSessionService, clientIpResolver, true, "Weird");
        when(authService.login(org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any()))
                .thenReturn(new AuthResponse("access", "2026123456", "홍길동", "ok", "refresh"));
        MockHttpServletResponse response = new MockHttpServletResponse();

        bogus.login(new LoginRequest("2026123456", "Password1!", false), new MockHttpServletRequest(), response);

        List<String> cookies = response.getHeaders(HttpHeaders.SET_COOKIE);
        assertThat(cookies).allSatisfy(cookie -> assertThat(cookie).contains("SameSite=Lax"));
    }

    @Test
    void loginSetsDeviceCookieScopedToLoginAndPassesThePresentedOneOn() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setCookies(new jakarta.servlet.http.Cookie("comsDevice", "presented-device"));
        request.addHeader(HttpHeaders.USER_AGENT, "TestBrowser/1.0");
        when(authService.login(org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.eq("presented-device"), org.mockito.ArgumentMatchers.eq("TestBrowser/1.0")))
                .thenReturn(new AuthResponse("access", "2026123456", "홍길동", "ok", "refresh", "fresh-device"));
        MockHttpServletResponse response = new MockHttpServletResponse();

        var result = controller.login(new LoginRequest("2026123456", "Password1!", false), request, response);

        assertThat(response.getHeaders(HttpHeaders.SET_COOKIE)).anySatisfy(cookie -> assertThat(cookie)
                .contains("comsDevice=fresh-device", "Path=/api/auth/login", "Max-Age=2592000",
                        "HttpOnly", "Secure", "SameSite=Lax"));
        assertThat(result.getBody().deviceToken()).isNull();
    }

    @Test
    void logoutLeavesTheDeviceCookieAlone() {
        MockHttpServletResponse response = new MockHttpServletResponse();

        controller.logout(new MockHttpServletRequest(), response);

        assertThat(response.getHeaders(HttpHeaders.SET_COOKIE)).noneSatisfy(cookie ->
                assertThat(cookie).contains("comsDevice"));
    }

    @Test
    void logoutClearsSessionHintAlongsideCredentials() {
        MockHttpServletResponse response = new MockHttpServletResponse();

        controller.logout(new MockHttpServletRequest(), response);

        assertThat(response.getHeaders(HttpHeaders.SET_COOKIE))
                .anySatisfy(cookie -> assertThat(cookie).contains("comsSession=", "Max-Age=0", "Path=/"));
    }

    @Test
    void logoutEndsTheRollingPaperSessionOfThisBrowser() {
        MockHttpServletResponse response = new MockHttpServletResponse();

        controller.logout(new MockHttpServletRequest(), response);

        // The same name and path the app sets it with; any other path would leave the cookie in place.
        assertThat(response.getHeaders(HttpHeaders.SET_COOKIE))
                .anySatisfy(cookie -> assertThat(cookie).contains("snowdrop_session=;", "Path=/snowdrop;", "Max-Age=0", "HttpOnly"));
    }
}
