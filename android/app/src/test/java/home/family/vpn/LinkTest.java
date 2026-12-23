package home.family.vpn;

import static org.junit.Assert.*;

import org.junit.Test;

public class LinkTest {
    private static final String GOOD = "vless://00000000-1111-2222-3333-444444444444@home.example.com:443?encryption=none"
            + "&flow=xtls-rprx-vision&security=reality&sni=www.example.com&fp=chrome&pbk=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
            + "&sid=0011aabb&type=tcp#Home-Test%20person";

    @Test public void readsAGoodLink() {
        Link l = Link.parse("  " + GOOD + "\n");
        assertEquals("home.example.com", l.host);
        assertEquals(443, l.port);
        assertEquals("0011aabb", l.shortId);
        assertTrue(l.registrationConfig().contains("\"id\":\"00000000-1111-2222-3333-444444444444\""));
        String tunnel = l.tunnelConfig("99999999-1111-2222-3333-444444444444");
        assertTrue(tunnel.contains("\"id\":\"99999999-1111-2222-3333-444444444444\"") && tunnel.contains("\"tun\""));
        assertFalse(tunnel.contains("00000000-1111"));
    }

    @Test public void rejectsBadLinks() {
        String[] bad = {null, "", "hello", "https://example.com/?a=b", GOOD.substring(0, 120), GOOD.replace("reality", "none"),
                GOOD.replace("sid=0011aabb", "sid=%22%7D"), GOOD.replace(":443", ""), GOOD.replace("sni=www.example.com", "sni=a\"b")};
        for (String s : bad) {
            try {
                Link.parse(s);
                fail("accepted: " + s);
            } catch (IllegalArgumentException expected) { }
        }
    }
}
