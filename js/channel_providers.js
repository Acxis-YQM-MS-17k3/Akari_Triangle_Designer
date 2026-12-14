/* channel_providers.js -- Akari Designer Series - external channel ids
 * =====================================================================
 * The outside channels (Google / Discord / X / QQ / WeChat) sign in with the
 * standard OAuth 2.0 authorisation-code flow plus PKCE. A browser cannot keep
 * a client secret, so only the (public) CLIENT ID lives in this file, and the
 * token exchange is done with the PKCE verifier instead of a secret.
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
    /* Google -- READY ONLY WITH A 「WEB APPLICATION」 CLIENT.
     * The desktop edition uses a 「Desktop app」 client, and Google refuses to
     * send a browser back to a page for that type (it only allows
     * http://127.0.0.1). Create one more client of type 「Web application」:
     *   https://console.cloud.google.com/apis/credentials
     *   -> Create credentials -> OAuth client ID -> Web application
     *   -> Authorised JavaScript origins:  https://<your site>
     *   -> Authorised redirect URIs:       https://<your site>/<page>
     * then paste its Client ID below (no secret is needed here).
     */
    google: { client_id: "" },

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
