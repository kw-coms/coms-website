package com.coms.backend.service;

import com.coms.backend.domain.TeamRandomizerRoom;
import com.coms.backend.dto.TeamRandomizerRoomSnapshotRequest;
import com.coms.backend.dto.TeamRandomizerRoomSnapshotResponse;
import com.coms.backend.repository.MemberRepository;
import com.coms.backend.repository.TeamRandomizerRoomRepository;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;

@Service
@Transactional
public class TeamRandomizerRoomService {
    private static final int MAX_ITEMS = 300;
    private static final int MAX_ROOMS_PER_MEMBER = 50;
    /** All six JSON columns together; a real room is a few KB. */
    private static final int MAX_SNAPSHOT_CHARS = 1_000_000;

    private final TeamRandomizerRoomRepository repository;
    private final MemberRepository memberRepository;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public TeamRandomizerRoomService(TeamRandomizerRoomRepository repository, MemberRepository memberRepository) {
        this.repository = repository;
        this.memberRepository = memberRepository;
    }

    public TeamRandomizerRoomSnapshotResponse saveSnapshot(String ownerStudentId, String pathRoomId, TeamRandomizerRoomSnapshotRequest request) {
        String owner = requireOwner(ownerStudentId);
        String roomId = clean(request.roomId());
        if (!roomId.equals(clean(pathRoomId))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "roomId mismatch");
        }

        String participants = writeList(limitStrings(request.participants()));
        String profiles = writeMap(request.profiles());
        String roles = writeList(limitStrings(request.roles()));
        String roleRules = writeMap(request.roleRules());
        String fairness = writeMap(request.fairness());
        String histories = writeList(limitObjects(request.histories()));
        if ((long) participants.length() + profiles.length() + roles.length() + roleRules.length()
                + fairness.length() + histories.length() > MAX_SNAPSHOT_CHARS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "TeamMate room snapshot is too large");
        }

        TeamRandomizerRoom room = repository.findByOwnerStudentIdAndRoomId(owner, roomId).orElse(null);
        if (room == null) {
            // Member row lock to commit: the member's parallel first saves take turns, so the count holds.
            memberRepository.findWithLockByStudentId(owner);
            if (repository.countByOwnerStudentId(owner) >= MAX_ROOMS_PER_MEMBER) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Too many TeamMate rooms");
            }
            room = new TeamRandomizerRoom();
        }
        room.setOwnerStudentId(owner);
        room.setRoomId(roomId);
        room.setRoomName(clean(request.roomName()));
        room.setOwnerName(clean(request.ownerName()).isBlank() ? owner : clean(request.ownerName()));
        room.setVersion(request.version() == null || request.version() < 1 ? 1 : request.version());
        room.setParticipantsJson(participants);
        room.setProfilesJson(profiles);
        room.setRolesJson(roles);
        room.setRoleRulesJson(roleRules);
        room.setFairnessJson(fairness);
        room.setHistoriesJson(histories);
        return toResponse(repository.save(room));
    }

    @Transactional(readOnly = true)
    public TeamRandomizerRoomSnapshotResponse getSnapshot(String ownerStudentId, String roomId) {
        String owner = requireOwner(ownerStudentId);
        return repository.findByOwnerStudentIdAndRoomId(owner, clean(roomId))
                .map(this::toResponse)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "TeamMate room snapshot not found"));
    }

    private TeamRandomizerRoomSnapshotResponse toResponse(TeamRandomizerRoom room) {
        return new TeamRandomizerRoomSnapshotResponse(
                room.getVersion(),
                room.getRoomId(),
                room.getRoomName(),
                room.getOwnerStudentId(),
                room.getOwnerName(),
                readStringList(room.getParticipantsJson()),
                readMap(room.getProfilesJson()),
                readStringList(room.getRolesJson()),
                readMap(room.getRoleRulesJson()),
                readMap(room.getFairnessJson()),
                readObjectList(room.getHistoriesJson()),
                room.getUpdatedAt()
        );
    }

    private String requireOwner(String ownerStudentId) {
        String owner = clean(ownerStudentId);
        if (owner.isBlank()) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        return owner;
    }

    private static String clean(String value) {
        return value == null ? "" : value.trim();
    }

    private static List<String> limitStrings(List<String> values) {
        return (values == null ? List.<String>of() : values).stream()
                .map(TeamRandomizerRoomService::clean)
                .filter(value -> !value.isBlank())
                .limit(MAX_ITEMS)
                .toList();
    }

    private static List<Object> limitObjects(List<Object> values) {
        return (values == null ? List.<Object>of() : values).stream().limit(MAX_ITEMS).toList();
    }

    private String writeList(Object value) {
        try {
            return objectMapper.writeValueAsString(value == null ? List.of() : value);
        } catch (Exception exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid snapshot list");
        }
    }

    private String writeMap(Map<String, Object> value) {
        try {
            return objectMapper.writeValueAsString(value == null ? Map.of() : value);
        } catch (Exception exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid snapshot object");
        }
    }

    private List<String> readStringList(String json) {
        try {
            return objectMapper.readValue(json, new TypeReference<List<String>>() {});
        } catch (Exception exception) {
            return List.of();
        }
    }

    private List<Object> readObjectList(String json) {
        try {
            return objectMapper.readValue(json, new TypeReference<List<Object>>() {});
        } catch (Exception exception) {
            return List.of();
        }
    }

    private Map<String, Object> readMap(String json) {
        try {
            return objectMapper.readValue(json, new TypeReference<Map<String, Object>>() {});
        } catch (Exception exception) {
            return Map.of();
        }
    }
}
