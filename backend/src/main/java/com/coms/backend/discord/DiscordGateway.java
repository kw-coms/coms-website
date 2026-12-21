package com.coms.backend.discord;

import java.net.URI;
import org.springframework.jdbc.core.JdbcTemplate;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.client.*;
import org.springframework.web.server.ResponseStatusException;

@Component
class DiscordGateway {
    private final String root;
    private final JdbcTemplate db;
    private static final String PREFIX = "인증 · ";
    private final String client, secret, bot, redirect;
    private final RestClient api;
    private final Map<String,String> ids = new HashMap<>();

    @org.springframework.beans.factory.annotation.Autowired
    DiscordGateway(@Value("${DISCORD_CLIENT_ID:}") String client,
                   @Value("${DISCORD_CLIENT_SECRET:}") String secret,
                   @Value("${DISCORD_BOT_TOKEN:}") String token,
                   @Value("${DISCORD_ROLE_IDS:}") String mapping,
                   @Value("${app.public-base-url:}") String origin,
                   @Value("${DISCORD_GUILD_ID:}") String guild, JdbcTemplate db) {
        this(client,secret,token,mapping,origin,guild,db,defaultClient());
    }

    private static RestClient defaultClient() {
        var factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Duration.ofSeconds(4));
        factory.setReadTimeout(Duration.ofSeconds(6));
        return RestClient.builder().requestFactory(factory).baseUrl("https://discord.com/api/v10").build();
    }

    DiscordGateway(String client, String secret, String token, String mapping, String origin, String guild, JdbcTemplate db, RestClient api) {
        this.root = guild.matches("[0-9]{17,20}") ? "/guilds/" + guild : "";
        this.db = db;
        this.client = client;
        this.secret = secret;
        this.bot = token;
        this.redirect = origin.replaceFirst("/+$","") + "/settings";
        this.api = api;
        if (!mapping.isBlank()) for (String pair : mapping.split(",")) {
            String[] parts = pair.trim().split("=", -1);
            if (parts.length != 2 || !parts[0].matches("재학생|졸업생|[1-9][0-9]{0,2}기")
                    || !parts[1].matches("[0-9]{17,20}") || ids.containsValue(parts[1])
                    || ids.putIfAbsent(parts[0], parts[1]) != null) {
                ids.clear();
                break;
            }
        }
    }

    boolean enabled() {
        return client.matches("[0-9]{17,20}") && !secret.isBlank() && !bot.isBlank()
                && redirect.startsWith("https://") && ids.keySet().containsAll(Set.of("재학생","졸업생")) && !root.isEmpty();
    }

    String authorize(String state, RosterRoles target) {
        if (!enabled()) throw unavailable();
        return "https://discord.com/oauth2/authorize?response_type=code&scope=identify&client_id=" + client
            + "&redirect_uri=" + URLEncoder.encode(redirect, StandardCharsets.UTF_8) + "&state=" + state;
    }

    record Token(String access_token) {}
    record Identity(String id) {}
    record Role(String id, String name, boolean managed, String permissions) {}
    record MemberRoles(List<String> roles) {}

    String identify(String code) {
        var form = new LinkedMultiValueMap<String,String>();
        form.add("client_id", client);
        form.add("client_secret", secret);
        form.add("grant_type", "authorization_code");
        form.add("code", code);
        form.add("redirect_uri", redirect);
        Token token = api.post().uri(URI.create("https://discord.com/api/oauth2/token"))
            .contentType(MediaType.APPLICATION_FORM_URLENCODED).body(form).retrieve().body(Token.class);
        if (token == null || token.access_token() == null) throw unavailable();
        Identity user = api.get().uri("/users/@me").headers(h -> h.setBearerAuth(token.access_token()))
            .retrieve().body(Identity.class);
        if (user == null || user.id() == null || !user.id().matches("[0-9]{17,20}")) throw unavailable();
        return user.id();
    }

    private <T> T get(String path, Class<T> type) {
        return api.get().uri(root + path).header("Authorization","Bot " + bot).retrieve().body(type);
    }

    void ensureMember(String user) {
        if (get("/members/" + user, MemberRoles.class) == null) throw unavailable();
    }

    private synchronized Map<String,String> roleIds(String generation) {
        var result = new HashMap<>(ids);
        db.query("SELECT generation, role_id FROM discord_cohort_roles", rs -> {
            result.put(rs.getString(1), rs.getString(2));
        });
        if (!result.containsKey(generation)) {
            if (!generation.matches("[1-9][0-9]{0,2}기")) throw unavailable();
            String name = PREFIX + generation;
            Role created = createLabel(name);
            db.update("INSERT INTO discord_cohort_roles(generation, role_id) VALUES (?,?)",generation,created.id());
            result.put(generation,created.id());
        }
        return result;
    }

    private Role createLabel(String name) {
        var roles = get("/roles", Role[].class);
        if (roles == null || Arrays.stream(roles).anyMatch(r -> name.equals(r.name()))) throw unavailable();
        Role created = api.post().uri(root + "/roles").header("Authorization","Bot " + bot)
            .body(Map.of("name",name,"permissions","0","hoist",false,"mentionable",false))
            .retrieve().body(Role.class);
        if (created == null || created.managed() || !name.equals(created.name())
            || !"0".equals(created.permissions()) || !created.id().matches("[0-9]{17,20}")) throw unavailable();
        return created;
    }

    record Department(String name, String id, String legacy) {}

    private synchronized String departmentRole(String name, List<String> current, Map<String,String> expected) {
        var entries = db.query("SELECT department, role_id, legacy_id FROM discord_department_roles",
            (rs, index) -> new Department(rs.getString(1), rs.getString(2), rs.getString(3)));
        String wanted = null;
        for (Department entry : entries) {
            String id = entry.id();
            String label = entry.legacy() == null ? entry.name() : PREFIX + entry.name();
            if (entry.name().equals(name)) {
                if (entry.legacy() != null && current.contains(entry.legacy())) {
                    // Never edit manually assigned roles above the bot.
                    wanted = null;
                } else {
                    if (id == null) {
                        Role created = createLabel(label);
                        id = created.id();
                        db.update("UPDATE discord_department_roles SET role_id=? WHERE department=? AND role_id IS NULL", id, name);
                    }
                    wanted = id;
                }
            }
            if (id != null) expected.put(id, label);
        }
        return wanted;
    }

    void sync(String user, RosterRoles target) {
        if (!enabled()) throw unavailable();
        String path = "/members/" + user;
        var current = get(path, MemberRoles.class);
        if (current == null || current.roles() == null) throw unavailable();
        var ids = roleIds(target.generation());
        Map<String,String> expected = new HashMap<>();
        ids.forEach((key, id) -> expected.put(id, PREFIX + key));
        Set<String> wanted = new HashSet<>(Set.of(ids.get(target.status()), ids.get(target.generation())));
        String department = departmentRole(target.department(), current.roles(), expected);
        if (department != null) wanted.add(department);
        var roles = get("/roles", Role[].class);
        if (roles == null) throw unavailable();
        Set<String> held = managed(current.roles(),expected);
        Set<String> validate = new HashSet<>(held);
        validate.addAll(wanted);
        for (Role r : roles) {
            if (r.name().equals(expected.get(r.id())) && !r.managed() && "0".equals(r.permissions())) validate.remove(r.id());
        }
        if (!validate.isEmpty()) throw unavailable();
        for (String id : wanted) if (!held.contains(id)) change(path, id, HttpMethod.PUT);
        for (String id : held) if (!wanted.contains(id)) change(path, id, HttpMethod.DELETE);
        if (!wanted.equals(managed(get(path, MemberRoles.class).roles(),expected))) throw unavailable();
    }

    private Set<String> managed(List<String> roles, Map<String,String> ids) {
        var held = new HashSet<>(roles);
        held.retainAll(ids.keySet());
        return held;
    }

    private void change(String path, String id, HttpMethod method) {
        api.method(method).uri(root + path + "/roles/" + id)
            .header("Authorization","Bot " + bot).retrieve().toBodilessEntity();
    }

    static ResponseStatusException unavailable() {
        return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "디스코드 연결 설정을 확인해 주세요.");
    }
}
