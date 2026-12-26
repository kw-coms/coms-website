package com.coms.backend.discord;

import com.coms.backend.repository.EligibleMemberRepository;
import com.coms.backend.service.AuthService;
import java.time.*;
import java.util.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/discord")
public class DiscordController {
    private final AuthService auth;
    private final EligibleMemberRepository roster;
    private final JdbcTemplate db;
    private final DiscordGateway gateway;
    private final Clock clock;

    DiscordController(AuthService auth, EligibleMemberRepository roster, JdbcTemplate db,
                      DiscordGateway gateway, Clock clock) {
        this.auth = auth;
        this.roster = roster;
        this.db = db;
        this.gateway = gateway;
        this.clock = clock;
    }

    record Link(long id, RosterRoles roles) {}
    record Callback(String code, String state) {}

    private Link verified(Authentication principal) {
        if (!gateway.enabled()) throw DiscordGateway.unavailable();
        if (principal == null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        var member = auth.getMe(principal.getName());
        if (!member.emailVerified()) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        var row = roster.findByStudentId(member.studentId())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN));
        return new Link(member.id(), RosterRoles.from(row, Year.now(clock).getValue()));
    }

    enum Blocker { EMAIL, ROSTER }
    /** What the settings page shows the member about their own account: linked or not, and the roles a sync gives. */
    record DiscordStatus(boolean enabled, boolean linked, RosterRoles roles, Blocker blocker) {}

    @GetMapping("/status")
    public DiscordStatus status(Authentication principal) {
        if (!gateway.enabled()) return new DiscordStatus(false, false, null, null);
        if (principal == null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        var member = auth.getMe(principal.getName());
        Boolean linked = db.queryForObject(
            "SELECT EXISTS(SELECT 1 FROM discord_links WHERE member_id=? AND discord_id IS NOT NULL)", Boolean.class, member.id());
        if (!member.emailVerified()) return new DiscordStatus(true, Boolean.TRUE.equals(linked), null, Blocker.EMAIL);
        try {
            return new DiscordStatus(true, Boolean.TRUE.equals(linked), verified(principal).roles(), null);
        } catch (ResponseStatusException e) {
            return new DiscordStatus(true, Boolean.TRUE.equals(linked), null, Blocker.ROSTER);
        }
    }

    @PostMapping("/start")
    public Map<String,String> start(Authentication principal) {
        Link link = verified(principal);
        String state = "coms-" + UUID.randomUUID();
        String url = gateway.authorize(state, link.roles());
        db.update("""
            INSERT INTO discord_links(member_id,nonce,expires_at) VALUES (?,?,?)
            ON CONFLICT(member_id) DO UPDATE SET nonce=excluded.nonce, expires_at=excluded.expires_at
            """, link.id(), state, clock.millis()+300000);
        return Map.of("url",url,"state",state);
    }

    @PostMapping("/finish")
    public RosterRoles finish(Authentication principal, @RequestBody Callback body) {
        Link link = verified(principal);
        if (body.code()==null || body.code().isBlank() || body.code().length()>512 || body.state()==null
            || db.update("UPDATE discord_links SET nonce=NULL,expires_at=NULL WHERE member_id=? AND nonce=? AND expires_at>?",
                link.id(),body.state(),clock.millis()) != 1)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        try {
            String user = gateway.identify(body.code());
            gateway.ensureMember(user);
            // Reserve both identifiers before granting roles. A failed sync can be retried with the same account.
            if (db.update("""
                    UPDATE discord_links SET discord_id=? WHERE member_id=? AND (discord_id IS NULL OR discord_id=?)
                    """, user,link.id(),user) != 1)
                throw new ResponseStatusException(HttpStatus.CONFLICT);
            gateway.sync(user, link.roles());
            return link.roles();
        } catch (DuplicateKeyException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        } catch (HttpClientErrorException.NotFound e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        } catch (RestClientException e) {
            throw DiscordGateway.unavailable();
        }
    }
}
