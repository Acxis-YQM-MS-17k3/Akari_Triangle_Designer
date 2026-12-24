/* channel_providers.js -- Akari Designer Series - external channel ids
 * =====================================================================
 * The outside channels (Google / Discord / X / QQ / WeChat) sign in with the
 * OAuth 2.0 / OpenID Connect. A browser cannot keep a client secret.
 * Google therefore returns an ID token in the URL fragment (no token
 * endpoint exchange and no secret); Discord uses authorisation code + PKCE.
 * The optional online server verifies external credentials again before
 * issuing a server-side session.
 *
 * The redirect address is the page itself: the code sends
 *     location.origin + location.pathname
 * which for a GitHub Pages deployment is one of
 *     https://acxis-yqm-ms-17k3.github.io/Akari_Designer/
 *     https://acxis-yqm-ms-17k3.github.io/Akari_Designer/index.html
 * Register the address you actually use (both, if you use both) at the
 * provider; the comparison is character by character.
 *
 * While a channel has an empty client_id the programme says so honestly (the
 * "Continue with ..." button stays disabled and explains why) instead of
 * pretending to sign in.
 */
window.AKARI_PROVIDERS = {
    /* Google -- READY. A 「Web application」 OAuth client of the project
     * akari-designer, separate from the desktop edition's one:
     *   Authorised JavaScript origin  https://acxis-yqm-ms-17k3.github.io
     *   Authorised redirect URIs      the two page addresses listed above
     * No secret is stored here: v2.0.0 uses the ID-token flow because
     * Google Web-application clients require client_secret at the code
     * exchange even with PKCE. The token is verified again by the online server.
     */
    google: { client_id: "1068127723909-k1hfoqsljllsus8oi5mo2ghps9k4hta2.apps.googleusercontent.com" },

    /* Discord -- READY. This is the same application as the desktop edition.
     * One step is still needed on Discord's side (OAuth2 -> Redirects):
     *   https://acxis-yqm-ms-17k3.github.io/Akari_Designer/
     *   https://acxis-yqm-ms-17k3.github.io/Akari_Designer/index.html
     * (plus http://127.0.0.1:8117/callback, which the desktop edition uses).
     * The application's public key is not involved in this flow.
     */
    discord: { client_id: "1580136709041946688" },

    /* X (Twitter) -- nothing registered yet:
     * https://developer.x.com/en/portal/dashboard -> OAuth 2.0 Client ID
     */
    x: { client_id: "" },

    /* QQ -- nothing registered yet: https://connect.qq.com/ -> APP ID */
    qq: { client_id: "" },

    /* WeChat -- nothing registered yet:
     * https://open.weixin.qq.com/ -> the Website application page -> AppID
     */
    wechat: { client_id: "" },

    /* E-mail uses no OAuth application; keep this line empty. */
    email: { client_id: "" },
};
