import { randomBytes, randomInt } from 'node:crypto';
import { ClubError, clubMemberId } from './club-store.mjs';
import { validGeneration, validProfileId } from './judge-progress.mjs';

const GRACE_MS = 60_000;
const MAX_EVENTS = 50;
const ID = /^[a-f0-9]{24}$/;
const LEGACY_CAPACITIES = new Set([4, 8, 16, 32]);
const fail = (status, message) => { throw new ClubError(status, message); };
const validTime = value => Number.isSafeInteger(value) && value >= 0;
const randomId = () => randomBytes(12).toString('hex');
const shuffleParticipants = participants => {
  const seeded = [...participants];
  for (let index = seeded.length - 1; index > 0; index--) {
    const swap = randomInt(index + 1);
    [seeded[index], seeded[swap]] = [seeded[swap], seeded[index]];
  }
  return seeded;
};
const ALIAS = /^참가자 \d+$/;
const cleanName = name => typeof name === 'string' && name.trim() && name.trim().length <= 30
  ? name.trim() : null;

function eventFor(state, id, canManage) {
  if (typeof id !== 'string' || !ID.test(id)) fail(400, '대회 주소를 확인해 주세요.');
  const event = state.events.find(item => item.id === id);
  if (!event || (!event.published && !canManage)) fail(404, '대회를 찾을 수 없어요.');
  return event;
}

function matchFor(event, matchId) {
  if (typeof matchId !== 'string' || !ID.test(matchId)) fail(400, '대진 주소를 확인해 주세요.');
  const round = event.rounds.find(item => item.matches.some(match => match.id === matchId));
  const match = round?.matches.find(item => item.id === matchId);
  if (!match) fail(404, '대진을 찾을 수 없어요.');
  return { round, match };
}

// A match with nobody in it has nothing to play: it is closed on creation instead of idling for the whole round.
function makeMatch(players) {
  return { id: randomId(), players, winner: null, result: players.some(Boolean) ? null : 'no-score', records: {} };
}

function roundSettings(event, index) {
  if (event.roundsConfig) return event.roundsConfig[index];
  return { durationMinutes: event.durationMinutes,
    problems: [{ number: event.problemNumbers[index], points: 1 }] };
}

function start(event, shuffle) {
  const players = shuffle(event.participants.map(item => item.member));
  const matchCount = 1 << (Math.ceil(Math.log2(players.length)) - 1);
  const byes = matchCount * 2 - players.length;
  const byeOrder = [
    ...Array.from({ length: matchCount }, (_, index) => index).filter(index => index % 2 === 0),
    ...Array.from({ length: matchCount }, (_, index) => index).filter(index => index % 2 !== 0),
  ];
  const byeSlots = new Set(byeOrder.slice(0, byes));
  const matches = [];
  let cursor = 0;
  for (let index = 0; index < matchCount; index++) {
    const first = players[cursor++];
    matches.push(makeMatch([first, byeSlots.has(index) ? null : players[cursor++]]));
  }
  const problemOffset = Math.ceil(Math.log2(event.capacity)) - Math.ceil(Math.log2(players.length));
  const settings = roundSettings(event, problemOffset);
  event.rounds = [{ number: 1, startsAt: event.startsAt,
    endsAt: event.startsAt + settings.durationMinutes * 60_000,
    problemNumber: settings.problems[0].number,
    ...(event.roundsConfig ? { problems: settings.problems.map(problem => ({ ...problem })) } : {}),
    matches }];
  event.status = 'running';
}

function participantScore(match, round, event, member) {
  const results = match.problemRecords?.[member] ?? {};
  let score = 0, attainedAt = 0;
  for (const problem of round.problems) {
    const record = results[problem.number];
    if (!record) continue;
    const earned = event.scoring === 'partial'
      ? Math.floor(problem.points * record.passed / record.total)
      : record.solved ? problem.points : 0;
    score += earned;
    if (earned > 0) attainedAt = Math.max(attainedAt, record.receivedAt);
  }
  return { score, attainedAt };
}

function chooseWinner(match, round, event) {
  const [first, second] = match.players;
  if (!first || !second) return first ?? second ?? null;
  if (event.roundsConfig) {
    const left = participantScore(match, round, event, first);
    const right = participantScore(match, round, event, second);
    if (left.score === 0 && right.score === 0) return null;
    if (left.score !== right.score) return left.score > right.score ? first : second;
    return left.attainedAt <= right.attainedAt ? first : second;
  }
  const left = match.records[first], right = match.records[second];
  if (!left && !right) return null;
  if (!left) return right.passed ? second : null;
  if (!right) return left.passed ? first : null;
  if (left.solved !== right.solved) return left.solved ? first : second;
  if (left.solved && right.solved) return left.receivedAt <= right.receivedAt ? first : second;
  if (left.passed !== right.passed) return left.passed > right.passed ? first : second;
  if (left.passed === 0) return null;
  return left.receivedAt <= right.receivedAt ? first : second;
}

function settle(event, time, shuffle) {
  if (event.status === 'registration' && time >= event.startsAt) {
    if (event.participants.length < 2) event.status = 'cancelled';
    else start(event, shuffle);
  }
  while (event.status === 'running') {
    const round = event.rounds.at(-1);
    if (time < round.endsAt + GRACE_MS && !round.matches.every(match => match.result)) break;
    for (const match of round.matches) {
      if (match.result) continue;
      match.winner = chooseWinner(match, round, event);
      if (match.players.some(player => player === null) && match.winner) match.result = 'bye';
      else if (!match.winner) match.result = 'no-score';
      else match.result = event.roundsConfig ? 'score' : match.records[match.winner]?.solved ? 'solved' : 'score';
    }
    const winners = round.matches.map(match => match.winner);
    if (round.matches.length === 1) {
      event.status = 'finished';
      event.champion = winners[0];
      break;
    }
    const startsAt = round.endsAt + GRACE_MS + event.breakMinutes * 60_000;
    const matches = [];
    for (let index = 0; index < winners.length; index += 2) {
      matches.push(makeMatch([winners[index], winners[index + 1] ?? null]));
    }
    const settingsIndex = Math.ceil(Math.log2(event.capacity)) - Math.log2(matches.length) - 1;
    const settings = roundSettings(event, settingsIndex);
    event.rounds.push({ number: round.number + 1, startsAt,
      endsAt: startsAt + settings.durationMinutes * 60_000,
      problemNumber: settings.problems[0].number,
      ...(event.roundsConfig ? { problems: settings.problems.map(problem => ({ ...problem })) } : {}),
      matches });
  }
}

function displayName(event, member) {
  return event.participants.find(item => item.member === member)?.name ?? null;
}

/** Who a name belongs to, so the page can show "60기 홍길동" and link the profile; null for nobody. */
function personOf(event, member) {
  const found = member ? event.participants.find(item => item.member === member) : null;
  return found ? { name: found.name, profileId: found.profileId ?? null, generation: found.generation ?? null } : null;
}

function view(event, member, canManage, time) {
  const summary = { id: event.id, title: event.title, startsAt: event.startsAt,
    capacity: event.capacity, durationMinutes: event.durationMinutes, breakMinutes: event.breakMinutes,
    registrationClosesAt: event.registrationClosesAt ?? event.startsAt,
    scoring: event.scoring ?? 'legacy',
    status: event.status, participantCount: event.participants.length,
    registered: event.participants.some(item => item.member === member),
    champion: event.champion ? displayName(event, event.champion) : null,
    championPerson: personOf(event, event.champion) };
  return { ...summary, rules: event.rules,
    participants: event.participants.map(item => item.name),
    participantPeople: event.participants.map(item => personOf(event, item.member)),
    problemNumbers: canManage ? [...event.problemNumbers] : null,
    roundsConfig: canManage && event.roundsConfig ? event.roundsConfig.map(settings => ({
      durationMinutes: settings.durationMinutes,
      problems: settings.problems.map(problem => ({ ...problem })),
    })) : null,
    rounds: event.rounds.map(round => ({
      number: round.number, startsAt: round.startsAt, endsAt: round.endsAt,
      problemNumber: canManage || time >= round.startsAt ? round.problemNumber : null,
      problems: canManage || time >= round.startsAt
        ? (round.problems ?? [{ number: round.problemNumber, points: 1 }]).map(problem => ({ ...problem })) : null,
      matches: round.matches.map((match, index) => ({
        id: match.id, number: index + 1,
        status: match.result ? 'finished' : time < round.startsAt ? 'waiting'
          : time < round.endsAt ? 'active' : 'settling',
        players: match.players.map(value => value ? displayName(event, value) : null),
        playerPeople: match.players.map(value => personOf(event, value)),
        winner: match.winner ? displayName(event, match.winner) : null,
        winnerPerson: personOf(event, match.winner),
        winnerSlot: match.winner ? match.players.indexOf(match.winner) : null,
        result: match.result,
        scores: match.result && event.roundsConfig
          ? match.players.map(player => player ? participantScore(match, round, event, player).score : 0) : null,
        isMine: match.players.includes(member),
        canSubmit: event.status === 'running' && match.players.includes(member) &&
          match.players.every(Boolean) && !match.result && time >= round.startsAt && time < round.endsAt,
      })),
    })) };
}

function summary(event, member) {
  return { id: event.id, title: event.title, startsAt: event.startsAt,
    capacity: event.capacity, durationMinutes: event.durationMinutes, breakMinutes: event.breakMinutes,
    registrationClosesAt: event.registrationClosesAt ?? event.startsAt,
    scoring: event.scoring ?? 'legacy',
    status: event.status, participantCount: event.participants.length,
    registered: event.participants.some(item => item.member === member),
    champion: event.champion ? displayName(event, event.champion) : null,
    championPerson: personOf(event, event.champion) };
}

export function createClubTournaments({ store, numberedProblems, now = Date.now, shuffle = shuffleParticipants }) {
  if (!store?.update || !numberedProblems || typeof now !== 'function' || typeof shuffle !== 'function') {
    throw new TypeError('Tournament store, numbered problems, and clock are required');
  }
  const currentTime = () => {
    const time = now();
    if (!validTime(time)) throw new RangeError('Invalid tournament clock');
    return time;
  };
  const selectMatch = (state, member, eventId, matchId, number, receivedAt, time) => {
    if (!validTime(receivedAt) || receivedAt > time) fail(400, '제출 시간을 확인할 수 없어요.');
    const event = eventFor(state, eventId, false);
    const { round, match } = matchFor(event, matchId);
    if (!event.participants.some(item => item.member === member) || !match.players.includes(member) || !match.players.every(Boolean)) {
      fail(403, '참가한 대진만 제출할 수 있어요.');
    }
    if (!(round.problems ?? [{ number: round.problemNumber }]).some(problem => problem.number === number)) {
      fail(400, '대진 문제 번호가 일치하지 않아요.');
    }
    return { event, round, match };
  };
  const known = new Map();
  return {
    /** Participants who joined before student ids were kept get their id and 기수 the next time they use the club pages. */
    async remember(key, name, generation, profileId) {
      const identity = `${name}\0${generation ?? ''}\0${profileId ?? ''}`;
      if (typeof name !== 'string' || !name || known.get(key) === identity) return;
      const member = clubMemberId(key);
      await store.update(state => {
        for (const event of state.events) {
          for (const item of event.participants) {
            if (item.member !== member || ALIAS.test(item.name)) continue;
            delete item.studentId;
            if (validProfileId(profileId)) item.profileId = profileId; else delete item.profileId;
            if (validGeneration(generation)) item.generation = generation; else delete item.generation;
          }
        }
      });
      known.set(key, identity);
    },
    async handle(key, body, { canManage = false, displayName: name = null, generation = null, profileId = null } = {}) {
      const member = clubMemberId(key);
      if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.action !== 'string') {
        fail(400, '대회 요청을 확인해 주세요.');
      }
      const time = currentTime();
      const listOf = state => ({ events: state.events.filter(event => canManage || event.published)
        .sort((a, b) => b.startsAt - a.startsAt).slice(0, MAX_EVENTS)
        .map(event => summary(event, member)) });
      const getOf = state => ({ event: view(eventFor(state, body.id, canManage), member, canManage, time) });
      return store.update(state => {
        for (const event of state.events) settle(event, time, shuffle);
        if (body.action === 'tournament-list') return listOf(state);
        if (body.action === 'tournament-save') {
          if (!canManage) fail(403, '회장만 대회를 관리할 수 있어요.');
          const title = typeof body.title === 'string' ? body.title.trim() : '';
          const rules = typeof body.rules === 'string' ? body.rules.trim() : '';
          const customized = Object.hasOwn(body, 'roundsConfig');
          const rounds = customized ? Math.ceil(Math.log2(body.capacity)) : Math.log2(body.capacity);
          const capacityValid = customized
            ? Number.isSafeInteger(body.capacity) && body.capacity >= 2 && body.capacity <= 64
            : LEGACY_CAPACITIES.has(body.capacity);
          const registrationClosesAt = body.registrationClosesAt ?? body.startsAt;
          const roundsValid = customized
            ? Array.isArray(body.roundsConfig) && body.roundsConfig.length === rounds &&
              body.roundsConfig.every(settings => settings && typeof settings === 'object' &&
                Number.isSafeInteger(settings.durationMinutes) && settings.durationMinutes >= 1 &&
                settings.durationMinutes <= 180 && Array.isArray(settings.problems) &&
                settings.problems.length >= 1 && settings.problems.length <= 12 &&
                new Set(settings.problems.map(problem => problem?.number)).size === settings.problems.length &&
                settings.problems.every(problem => problem && Number.isSafeInteger(problem.number) &&
                  Object.hasOwn(numberedProblems, problem.number) && Number.isSafeInteger(problem.points) &&
                  problem.points >= 1 && problem.points <= 1000))
            : Number.isInteger(body.durationMinutes) && body.durationMinutes >= 5 &&
              body.durationMinutes <= 60 && Array.isArray(body.problemNumbers) &&
              body.problemNumbers.length === rounds && new Set(body.problemNumbers).size === rounds &&
              body.problemNumbers.every(number => Number.isSafeInteger(number) && Object.hasOwn(numberedProblems, number));
          if (!title || title.length > 80 || !rules || rules.length > 2000 ||
              !validTime(body.startsAt) || body.startsAt <= time || !capacityValid ||
              !validTime(registrationClosesAt) || registrationClosesAt <= time ||
              registrationClosesAt > body.startsAt ||
              (customized && body.scoring !== undefined && body.scoring !== 'full' && body.scoring !== 'partial') ||
              !Number.isInteger(body.breakMinutes) || body.breakMinutes < 0 || body.breakMinutes > 30 ||
              !roundsValid) {
            fail(400, '대회 제목·규칙·시작 시각·라운드 문제를 확인해 주세요.');
          }
          let event;
          if (body.id === undefined) {
            if (state.events.length >= MAX_EVENTS) {
              const oldest = state.events.filter(item => item.status === 'finished' || item.status === 'cancelled')
                .sort((left, right) => left.startsAt - right.startsAt)[0];
              if (oldest) state.events.splice(state.events.indexOf(oldest), 1);
            }
            if (state.events.length >= MAX_EVENTS) fail(503, '대회 등록 공간이 가득 찼어요.');
            let id;
            do { id = randomId(); } while (state.events.some(item => item.id === id));
            event = { id, status: 'draft', published: false, participants: [], rounds: [], champion: null };
            state.events.push(event);
          } else {
            event = eventFor(state, body.id, true);
            if (event.status !== 'draft') fail(409, '공개 전 대회만 수정할 수 있어요.');
          }
          Object.assign(event, { title, rules, startsAt: body.startsAt, capacity: body.capacity,
            durationMinutes: customized ? body.roundsConfig[0].durationMinutes : body.durationMinutes,
            breakMinutes: body.breakMinutes, registrationClosesAt,
            scoring: customized ? body.scoring ?? 'full' : 'legacy',
            roundsConfig: customized ? body.roundsConfig.map(settings => ({
              durationMinutes: settings.durationMinutes,
              problems: settings.problems.map(problem => ({ number: problem.number, points: problem.points })),
            })) : undefined,
            problemNumbers: customized ? body.roundsConfig.map(settings => settings.problems[0].number)
              : [...body.problemNumbers] });
          return { event: view(event, member, canManage, time) };
        }
        const event = eventFor(state, body.id, canManage);
        if (body.action === 'tournament-get') return getOf(state);
        if (body.action === 'tournament-publish') {
          if (!canManage) fail(403, '회장만 대회를 관리할 수 있어요.');
          // Opening registration after its own deadline would publish an event nobody can join.
          if (event.status !== 'draft' || event.startsAt <= time || (event.registrationClosesAt ?? event.startsAt) <= time) fail(409, '공개할 수 없는 대회예요.');
          event.status = 'registration';
          event.published = true;
        } else if (body.action === 'tournament-cancel') {
          if (!canManage) fail(403, '회장만 대회를 관리할 수 있어요.');
          if (event.status === 'finished' || event.status === 'cancelled') fail(409, '이미 종료된 대회예요.');
          event.status = 'cancelled';
        } else if (body.action === 'tournament-join') {
          if (event.status !== 'registration' || time >= (event.registrationClosesAt ?? event.startsAt)) fail(409, '참가 신청이 끝난 대회예요.');
          if (event.participants.some(item => item.member === member)) fail(409, '이미 참가 신청했어요.');
          if (event.participants.length >= event.capacity) fail(409, '참가 인원이 가득 찼어요.');
          const label = cleanName(name) ?? `참가자 ${event.participants.length + 1}`;
          // A member without a usable name joins as an alias ("참가자 N"): no id and no 기수 to find them by.
          event.participants.push({ member, name: label, ...(cleanName(name) && validProfileId(profileId) ? { profileId } : {}),
            ...(cleanName(name) && validGeneration(generation) ? { generation } : {}) });
        } else if (body.action === 'tournament-leave') {
          if (event.status !== 'registration' || time >= (event.registrationClosesAt ?? event.startsAt)) fail(409, '참가 취소 기간이 지났어요.');
          const index = event.participants.findIndex(item => item.member === member);
          if (index < 0) fail(409, '참가 신청 내역이 없어요.');
          event.participants.splice(index, 1);
        } else fail(400, '지원하지 않는 대회 요청이에요.');
        return { event: view(event, member, canManage, time) };
      });
    },
    async assertSubmission(key, eventId, matchId, problemNumber, receivedAt) {
      const member = clubMemberId(key);
      const time = currentTime();
      return store.update(state => {
        for (const event of state.events) settle(event, time, shuffle);
        const { event, round, match } = selectMatch(state, member, eventId, matchId, problemNumber, receivedAt, time);
        if (event.status !== 'running' || match.result || receivedAt < round.startsAt ||
            receivedAt >= round.endsAt || time >= round.endsAt + GRACE_MS) {
          fail(409, '대진 제출 시간이 지났어요.');
        }
        return { event: view(event, member, false, time) };
      });
    },
    async recordResult(key, eventId, matchId, problemNumber, receivedAt, { passed, total, solved }) {
      const member = clubMemberId(key);
      const time = currentTime();
      if (!Number.isSafeInteger(passed) || passed < 0 || typeof solved !== 'boolean') {
        fail(400, '채점 결과를 확인할 수 없어요.');
      }
      return store.update(state => {
        const { event, round, match } = selectMatch(state, member, eventId, matchId, problemNumber, receivedAt, time);
        if (event.status !== 'running' || match.result || receivedAt < round.startsAt ||
            receivedAt >= round.endsAt || time >= round.endsAt + GRACE_MS) {
          settle(event, time, shuffle);
          return { recorded: false };
        }
        if (event.roundsConfig) {
          if (!Number.isSafeInteger(total) || total < 1 || passed > total || solved !== (passed === total)) {
            fail(400, '채점 결과를 확인할 수 없어요.');
          }
          const records = match.problemRecords ??= {};
          const memberRecords = records[member] ??= {};
          const previous = memberRecords[problemNumber];
          const points = round.problems.find(problem => problem.number === problemNumber).points;
          const score = result => event.scoring === 'partial'
            ? Math.floor(points * result.passed / result.total) : result.solved ? points : 0;
          const current = { passed, total, solved, receivedAt };
          if (!previous || score(current) > score(previous) ||
              (score(current) === score(previous) && receivedAt < previous.receivedAt)) {
            memberRecords[problemNumber] = current;
          }
          return { recorded: true };
        }
        const previous = match.records[member];
        if (!previous || (solved && !previous.solved) ||
            (solved === previous.solved && (passed > previous.passed ||
              (passed === previous.passed && receivedAt < previous.receivedAt)))) {
          match.records[member] = { passed, solved, receivedAt };
        }
        return { recorded: true };
      });
    },
  };
}
