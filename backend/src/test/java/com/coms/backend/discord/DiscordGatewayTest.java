package com.coms.backend.discord;

import org.junit.jupiter.api.Test;
import org.springframework.http.*;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

class DiscordGatewayTest {
    private static final String URL = "https://discord.com/api/v10";
    private static final String ROOT = URL + "/guilds/10000000000000000";
    private static final String USER = "10000000000000001";
    private static final String MEMBER = ROOT + "/members/" + USER;
    private static final String MAPPING = "재학생=10000000000000002,졸업생=10000000000000003,60기=10000000000000004";
    private static final String ROLES = """
        [{"id":"10000000000000002","name":"인증 · 재학생","managed":false,"permissions":"0"},
         {"id":"10000000000000003","name":"인증 · 졸업생","managed":false,"permissions":"0"},
         {"id":"10000000000000004","name":"인증 · 60기","managed":false,"permissions":"0"}]
        """;
    private final RestClient.Builder builder = RestClient.builder().baseUrl(URL);
    private final MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
    private final DiscordGateway gateway = new DiscordGateway(USER,"secret","test",MAPPING,"https://example.com","10000000000000000",org.mockito.Mockito.mock(org.springframework.jdbc.core.JdbcTemplate.class),builder.build());
    private final RosterRoles target = new RosterRoles("60기","재학생");

    @Test void changesOnlyConfiguredRolesAndChecksResult() {
        server.expect(requestTo(MEMBER)).andExpect(header("Authorization","Bot test"))
            .andRespond(withSuccess("{\"roles\":[\"10000000000000003\",\"10000000000000004\",\"999\"]}", MediaType.APPLICATION_JSON));
        server.expect(requestTo(ROOT+"/roles")).andRespond(withSuccess(ROLES,MediaType.APPLICATION_JSON));
        server.expect(requestTo(MEMBER+"/roles/10000000000000002")).andExpect(method(HttpMethod.PUT)).andRespond(withNoContent());
        server.expect(requestTo(MEMBER+"/roles/10000000000000003")).andExpect(method(HttpMethod.DELETE)).andRespond(withNoContent());
        server.expect(requestTo(MEMBER)).andRespond(withSuccess("{\"roles\":[\"10000000000000002\",\"10000000000000004\",\"999\"]}",MediaType.APPLICATION_JSON));
        gateway.sync(USER,target);
        server.verify();
    }
    @Test void refreshReplacesOnlyManagedDepartment() {
        var db = org.mockito.Mockito.mock(org.springframework.jdbc.core.JdbcTemplate.class);
        org.mockito.Mockito.doReturn(java.util.List.of(
            new DiscordGateway.Department("수학과","10000000000000005",null),
            new DiscordGateway.Department("화학과","10000000000000006",null)))
            .when(db).query(org.mockito.Mockito.contains("discord_department_roles"),
                org.mockito.Mockito.<org.springframework.jdbc.core.RowMapper<DiscordGateway.Department>>any());
        var gateway = new DiscordGateway(USER,"secret","test",MAPPING,"https://example.com","10000000000000000",db,builder.build());
        String before = "{\"roles\":[\"10000000000000002\",\"10000000000000004\",\"10000000000000005\",\"999\"]}";
        String roles = ROLES.substring(0,ROLES.lastIndexOf(']')) + """
            ,{"id":"10000000000000005","name":"수학과","managed":false,"permissions":"0"},
             {"id":"10000000000000006","name":"화학과","managed":false,"permissions":"0"}]
            """;
        server.expect(requestTo(MEMBER)).andRespond(withSuccess(before,MediaType.APPLICATION_JSON));
        server.expect(requestTo(ROOT+"/roles")).andRespond(withSuccess(roles,MediaType.APPLICATION_JSON));
        server.expect(requestTo(MEMBER+"/roles/10000000000000006")).andExpect(method(HttpMethod.PUT)).andRespond(withNoContent());
        server.expect(requestTo(MEMBER+"/roles/10000000000000005")).andExpect(method(HttpMethod.DELETE)).andRespond(withNoContent());
        server.expect(requestTo(MEMBER)).andRespond(withSuccess(before.replace("00005","00006"),MediaType.APPLICATION_JSON));
        gateway.sync(USER,new RosterRoles("60기","재학생","화학과"));
        server.verify();
    }

    @Test void rejectsPrivilegesBeforeWriting() {
        server.expect(requestTo(MEMBER)).andRespond(withSuccess("{\"roles\":[]}",MediaType.APPLICATION_JSON));
        server.expect(requestTo(ROOT+"/roles")).andRespond(withSuccess(ROLES.replace("\"0\"","\"8\""),MediaType.APPLICATION_JSON));
        assertThrows(ResponseStatusException.class, () -> gateway.sync(USER,target));
        server.verify();
    }
    @Test void exchangesOnlyIdentityScope() {
        assertTrue(gateway.authorize("nonce",target).contains("scope=identify&"));
        server.expect(requestTo("https://discord.com/api/oauth2/token")).andExpect(method(HttpMethod.POST))
            .andRespond(withSuccess("{\"access_token\":\"test-token\"}",MediaType.APPLICATION_JSON));
        server.expect(requestTo(URL+"/users/@me")).andExpect(header("Authorization","Bearer test-token"))
            .andRespond(withSuccess("{\"id\":\""+USER+"\"}",MediaType.APPLICATION_JSON));
        assertEquals(USER,gateway.identify("code"));
        server.verify();
    }
    @Test void createsMissingCohortWithoutPrivileges() {
        var fresh = new DiscordGateway(USER,"secret","test",MAPPING.split(",60기")[0],
            "https://example.com","10000000000000000",org.mockito.Mockito.mock(org.springframework.jdbc.core.JdbcTemplate.class),builder.build());
        server.expect(requestTo(MEMBER)).andRespond(withSuccess("{\"roles\":[\"10000000000000002\"]}",MediaType.APPLICATION_JSON));
        server.expect(requestTo(ROOT+"/roles")).andRespond(withSuccess("[]",MediaType.APPLICATION_JSON));
        server.expect(requestTo(ROOT+"/roles")).andExpect(method(HttpMethod.POST))
            .andExpect(jsonPath("$.permissions").value("0"))
            .andRespond(withSuccess(ROLES.substring(ROLES.lastIndexOf('{'),ROLES.lastIndexOf('}')+1),MediaType.APPLICATION_JSON));
        server.expect(requestTo(ROOT+"/roles")).andRespond(withSuccess(ROLES,MediaType.APPLICATION_JSON));
        server.expect(requestTo(MEMBER+"/roles/10000000000000004")).andExpect(method(HttpMethod.PUT)).andRespond(withNoContent());
        server.expect(requestTo(MEMBER)).andRespond(withSuccess("{\"roles\":[\"10000000000000002\",\"10000000000000004\"]}",MediaType.APPLICATION_JSON));
        fresh.sync(USER,target);
        server.verify();
    }
}
