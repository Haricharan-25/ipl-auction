import {
  createLiveMatchState,
  finishMatchInstantly,
  buildFinalMatchResult,
  prepareTeamForMatch,
  serializeLiveMatch
} from './matchEngine.js';

export function computeAuctionAwards(teams, preparedEntries) {
  let mostExpensive = null;
  let bestBargain = null;

  for (const t of teams) {
    for (const p of t.squad || []) {
      const price = p.soldPrice || p.basePrice || 20;
      if (!mostExpensive || price > mostExpensive.soldPrice) {
        mostExpensive = {
          name: p.name,
          playerName: p.name,
          role: p.role,
          country: p.country,
          imageUrl: p.imageUrl ?? null,
          teamName: t.teamName,
          teamColor: t.color,
          soldPrice: price
        };
      }
      const valuePerCrore = Number(((p.ratings.overall * 100) / price).toFixed(1));
      if (
        !bestBargain ||
        valuePerCrore > bestBargain.valuePerCrore ||
        (valuePerCrore === bestBargain.valuePerCrore && p.ratings.overall > bestBargain.overall)
      ) {
        bestBargain = {
          name: p.name,
          playerName: p.name,
          role: p.role,
          imageUrl: p.imageUrl ?? null,
          overall: p.ratings.overall,
          teamName: t.teamName,
          teamColor: t.color,
          soldPrice: price,
          valuePerCrore
        };
      }
    }
  }

  const strongestEntry = [...preparedEntries].sort(
    (a, b) => b.ratings.overall - a.ratings.overall || b.ratings.batting - a.ratings.batting
  )[0];

  const strongestXI = strongestEntry
    ? {
        teamId: strongestEntry.teamId,
        teamName: strongestEntry.teamName,
        color: strongestEntry.color,
        logo: strongestEntry.logo,
        overall: strongestEntry.ratings.overall,
        batting: strongestEntry.ratings.batting,
        bowling: strongestEntry.ratings.bowling
      }
    : null;

  return {
    mostExpensive,
    bestBargain,
    strongestXI
  };
}

export function createTournamentState(teams, pitchType = 'RANDOM') {
  const prepared = teams.map((t) => prepareTeamForMatch(t));

  const standings = prepared
    .map((entry) => ({
      teamId: entry.teamId,
      teamName: entry.teamName,
      color: entry.color,
      logo: entry.logo,
      ratings: entry.ratings,
      xiCount: entry.xi.length,
      played: 0,
      won: 0,
      lost: 0,
      tied: 0,
      points: 0,
      runsFor: 0,
      oversFor: 0,
      runsAgainst: 0,
      oversAgainst: 0,
      nrr: 0
    }))
    .sort((a, b) => b.ratings.overall - a.ratings.overall);

  const leagueFixtures = [];
  let matchNo = 1;
  for (let i = 0; i < prepared.length; i++) {
    for (let j = i + 1; j < prepared.length; j++) {
      const swapHome = (i + j) % 2 === 1;
      const teamA = swapHome ? prepared[j] : prepared[i];
      const teamB = swapHome ? prepared[i] : prepared[j];
      leagueFixtures.push({
        id: `L-${matchNo}`,
        matchNo,
        stage: 'LEAGUE',
        title: `League Match ${matchNo}`,
        teamAId: teamA.teamId,
        teamAName: teamA.teamName,
        teamAColor: teamA.color,
        teamALogo: teamA.logo,
        teamBId: teamB.teamId,
        teamBName: teamB.teamName,
        teamBColor: teamB.color,
        teamBLogo: teamB.logo,
        status: 'PENDING',
        result: null
      });
      matchNo++;
    }
  }

  return {
    stage: 'LEAGUE', // LEAGUE -> PLAYOFFS -> COMPLETED
    pitchType,
    standings,
    leagueFixtures,
    playoffFixtures: [],
    completedMatches: [],
    playerStats: {},
    orangeCap: null,
    purpleCap: null,
    mvpAward: null,
    orangeLeaderboard: [],
    purpleLeaderboard: [],
    mvpLeaderboard: [],
    champion: null,
    championMargin: '',
    awards: computeAuctionAwards(teams, prepared)
  };
}

function accumulatePlayerStats(tournament, matchResult) {
  const teamMeta = new Map([
    [matchResult.teamA.id, matchResult.teamA],
    [matchResult.teamB.id, matchResult.teamB]
  ]);

  const ensureStat = (player, teamId) => {
    if (!player?.id) return null;
    if (!tournament.playerStats[player.id]) {
      const tm = teamMeta.get(teamId) || {};
      tournament.playerStats[player.id] = {
        id: player.id,
        name: player.name,
        role: player.role,
        imageUrl: player.imageUrl ?? null,
        teamId,
        teamName: tm.name || '',
        teamColor: tm.color || '#F59E0B',
        runs: 0,
        ballsFaced: 0,
        fours: 0,
        sixes: 0,
        dismissals: 0,
        ballsBowled: 0,
        runsConceded: 0,
        wickets: 0,
        potmCount: 0
      };
    }
    return tournament.playerStats[player.id];
  };

  for (const inn of [matchResult.firstInnings, matchResult.secondInnings]) {
    if (!inn) continue;
    for (const b of inn.battingCard || []) {
      const st = ensureStat(b, inn.teamId);
      if (!st) continue;
      st.runs += b.runs;
      st.ballsFaced += b.balls;
      st.fours += b.fours;
      st.sixes += b.sixes;
      if (b.isOut) st.dismissals += 1;
    }
    for (const bw of inn.bowlingCard || []) {
      const st = ensureStat(bw, inn.bowlingTeamId);
      if (!st) continue;
      st.ballsBowled += bw.balls;
      st.runsConceded += bw.runsConceded;
      st.wickets += bw.wickets;
    }
  }

  if (matchResult.mvpPlayer?.id && tournament.playerStats[matchResult.mvpPlayer.id]) {
    tournament.playerStats[matchResult.mvpPlayer.id].potmCount += 1;
  }

  const allStats = Object.values(tournament.playerStats).map((s) => {
    const strikeRate =
      s.ballsFaced > 0 ? Number(((s.runs * 100) / s.ballsFaced).toFixed(1)) : 0;
    const economy =
      s.ballsBowled > 0 ? Number((s.runsConceded / (s.ballsBowled / 6)).toFixed(2)) : 99;
    const overs = `${Math.floor(s.ballsBowled / 6)}.${s.ballsBowled % 6}`;
    const impactPoints = Number(
      (
        s.runs * 1 +
        s.fours * 1.5 +
        s.sixes * 2.5 +
        s.wickets * 22 -
        s.runsConceded * 0.1 +
        s.potmCount * 15
      ).toFixed(1)
    );
    return {
      ...s,
      strikeRate,
      economy: s.ballsBowled > 0 ? economy : 0,
      overs,
      impactPoints
    };
  });

  tournament.orangeLeaderboard = [...allStats]
    .filter((s) => s.runs > 0)
    .sort((a, b) => b.runs - a.runs || b.strikeRate - a.strikeRate)
    .slice(0, 5);

  tournament.purpleLeaderboard = [...allStats]
    .filter((s) => s.wickets > 0 || s.ballsBowled > 0)
    .sort((a, b) => b.wickets - a.wickets || a.economy - b.economy)
    .slice(0, 5);

  tournament.mvpLeaderboard = [...allStats]
    .sort((a, b) => b.impactPoints - a.impactPoints)
    .slice(0, 5);

  tournament.orangeCap = tournament.orangeLeaderboard[0] || null;
  tournament.purpleCap = tournament.purpleLeaderboard[0] || null;
  tournament.mvpAward = tournament.mvpLeaderboard[0] || null;
}

function fillFixtureTeams(fixture, standingsMap) {
  const tA = standingsMap.get(fixture.teamAId);
  const tB = standingsMap.get(fixture.teamBId);
  if (tA) {
    fixture.teamAName = tA.teamName;
    fixture.teamAColor = tA.color;
    fixture.teamALogo = tA.logo;
  }
  if (tB) {
    fixture.teamBName = tB.teamName;
    fixture.teamBColor = tB.color;
    fixture.teamBLogo = tB.logo;
  }
}

function buildPlayoffsIfReady(tournament) {
  const standingsMap = new Map(tournament.standings.map((s) => [s.teamId, s]));
  const totalTeams = tournament.standings.length;

  if (
    tournament.stage === 'LEAGUE' &&
    tournament.leagueFixtures.every((f) => f.status === 'COMPLETED')
  ) {
    tournament.stage = 'PLAYOFFS';
    const nextMatchNo = tournament.completedMatches.length + 1;

    if (totalTeams >= 4) {
      const s1 = tournament.standings[0];
      const s2 = tournament.standings[1];
      const s3 = tournament.standings[2];
      const s4 = tournament.standings[3];

      tournament.playoffFixtures = [
        {
          id: 'Q1',
          matchNo: nextMatchNo,
          stage: 'Q1',
          title: 'Qualifier 1 (#1 vs #2)',
          teamAId: s1.teamId,
          teamAName: s1.teamName,
          teamAColor: s1.color,
          teamALogo: s1.logo,
          teamBId: s2.teamId,
          teamBName: s2.teamName,
          teamBColor: s2.color,
          teamBLogo: s2.logo,
          status: 'PENDING',
          result: null
        },
        {
          id: 'ELIM',
          matchNo: nextMatchNo + 1,
          stage: 'ELIM',
          title: 'Eliminator (#3 vs #4)',
          teamAId: s3.teamId,
          teamAName: s3.teamName,
          teamAColor: s3.color,
          teamALogo: s3.logo,
          teamBId: s4.teamId,
          teamBName: s4.teamName,
          teamBColor: s4.color,
          teamBLogo: s4.logo,
          status: 'PENDING',
          result: null
        },
        {
          id: 'Q2',
          matchNo: nextMatchNo + 2,
          stage: 'Q2',
          title: 'Qualifier 2 (Loser Q1 vs Winner Elim)',
          teamAId: null,
          teamAName: 'Loser Qualifier 1',
          teamAColor: '#64748b',
          teamALogo: null,
          teamBId: null,
          teamBName: 'Winner Eliminator',
          teamBColor: '#64748b',
          teamBLogo: null,
          status: 'WAITING',
          result: null
        },
        {
          id: 'FINAL',
          matchNo: nextMatchNo + 3,
          stage: 'FINAL',
          title: 'Grand Final',
          teamAId: null,
          teamAName: 'Winner Qualifier 1',
          teamAColor: '#F59E0B',
          teamALogo: null,
          teamBId: null,
          teamBName: 'Winner Qualifier 2',
          teamBColor: '#F59E0B',
          teamBLogo: null,
          status: 'WAITING',
          result: null
        }
      ];
    } else {
      // 2 or 3 teams -> Top 2 advance directly to Grand Final
      const s1 = tournament.standings[0];
      const s2 = tournament.standings[1] || tournament.standings[0];
      tournament.playoffFixtures = [
        {
          id: 'FINAL',
          matchNo: nextMatchNo,
          stage: 'FINAL',
          title: 'Grand Final',
          teamAId: s1.teamId,
          teamAName: s1.teamName,
          teamAColor: s1.color,
          teamALogo: s1.logo,
          teamBId: s2.teamId,
          teamBName: s2.teamName,
          teamBColor: s2.color,
          teamBLogo: s2.logo,
          status: 'PENDING',
          result: null
        }
      ];
    }
  }

  if (tournament.stage === 'PLAYOFFS') {
    const q1 = tournament.playoffFixtures.find((f) => f.id === 'Q1');
    const elim = tournament.playoffFixtures.find((f) => f.id === 'ELIM');
    const q2 = tournament.playoffFixtures.find((f) => f.id === 'Q2');
    const fin = tournament.playoffFixtures.find((f) => f.id === 'FINAL');

    if (q1?.status === 'COMPLETED' && elim?.status === 'COMPLETED' && q2?.status === 'WAITING') {
      q2.teamAId = q1.result.loserId;
      q2.teamBId = elim.result.winnerId;
      q2.status = 'PENDING';
      fillFixtureTeams(q2, standingsMap);
    }

    if (q1?.status === 'COMPLETED' && q2?.status === 'COMPLETED' && fin?.status === 'WAITING') {
      fin.teamAId = q1.result.winnerId;
      fin.teamBId = q2.result.winnerId;
      fin.status = 'PENDING';
      fillFixtureTeams(fin, standingsMap);
    }

    if (fin?.status === 'COMPLETED') {
      tournament.stage = 'COMPLETED';
      const champRow = standingsMap.get(fin.result.winnerId);
      tournament.champion = champRow
        ? { ...champRow, finalResult: fin.result.resultText }
        : {
            teamId: fin.result.winnerId,
            teamName:
              fin.result.winnerId === fin.result.teamA.id
                ? fin.result.teamA.name
                : fin.result.teamB.name,
            color:
              fin.result.winnerId === fin.result.teamA.id
                ? fin.result.teamA.color
                : fin.result.teamB.color,
            logo:
              fin.result.winnerId === fin.result.teamA.id
                ? fin.result.teamA.logo
                : fin.result.teamB.logo,
            finalResult: fin.result.resultText
          };
      tournament.championMargin = fin.result.resultText;
    }
  }
}

export function applyCompletedMatchToTournament(tournament, matchResult) {
  tournament.completedMatches.push(matchResult);

  const fixtureList =
    matchResult.stage === 'LEAGUE' ? tournament.leagueFixtures : tournament.playoffFixtures;
  const fixture = fixtureList.find((f) => f.id === matchResult.fixtureId);
  if (fixture) {
    fixture.status = 'COMPLETED';
    fixture.result = matchResult;
  }

  // Only LEAGUE matches update League Points Table & NRR
  if (matchResult.stage === 'LEAGUE') {
    const standingsMap = new Map(tournament.standings.map((s) => [s.teamId, s]));
    const firstInn = matchResult.firstInnings;
    const secondInn = matchResult.secondInnings;

    const batFirst = standingsMap.get(firstInn.teamId);
    const batSecond = standingsMap.get(secondInn.teamId);

    if (batFirst && batSecond) {
      batFirst.played += 1;
      batSecond.played += 1;

      batFirst.runsFor += firstInn.runs;
      batFirst.oversFor += firstInn.oversFloat;
      batFirst.runsAgainst += secondInn.runs;
      batFirst.oversAgainst += secondInn.oversFloat;

      batSecond.runsFor += secondInn.runs;
      batSecond.oversFor += secondInn.oversFloat;
      batSecond.runsAgainst += firstInn.runs;
      batSecond.oversAgainst += firstInn.oversFloat;

      if (matchResult.winnerId === batFirst.teamId) {
        batFirst.won += 1;
        batFirst.points += 2;
        batSecond.lost += 1;
      } else if (matchResult.winnerId === batSecond.teamId) {
        batSecond.won += 1;
        batSecond.points += 2;
        batFirst.lost += 1;
      } else {
        batFirst.tied += 1;
        batSecond.tied += 1;
        batFirst.points += 1;
        batSecond.points += 1;
      }

      for (const s of tournament.standings) {
        const forRate = s.oversFor > 0 ? s.runsFor / s.oversFor : 0;
        const againstRate = s.oversAgainst > 0 ? s.runsAgainst / s.oversAgainst : 0;
        s.nrr = Number((forRate - againstRate).toFixed(3));
      }

      tournament.standings.sort((a, b) => {
        if (b.points !== a.points) return b.points - a.points;
        if (b.nrr !== a.nrr) return b.nrr - a.nrr;
        return b.ratings.overall - a.ratings.overall;
      });
    }
  }

  accumulatePlayerStats(tournament, matchResult);
  buildPlayoffsIfReady(tournament);
  return tournament;
}

export function getNextPlayableFixture(tournament) {
  if (!tournament || tournament.stage === 'COMPLETED') return null;
  if (tournament.stage === 'LEAGUE') {
    return tournament.leagueFixtures.find((f) => f.status === 'PENDING') || null;
  }
  return (
    tournament.playoffFixtures.find(
      (f) => f.status === 'PENDING' && f.teamAId && f.teamBId
    ) || null
  );
}

export function simulateAllRemainingLeagueFixtures(tournament, teamsById) {
  while (tournament.stage === 'LEAGUE') {
    const next = getNextPlayableFixture(tournament);
    if (!next) break;
    const matchState = createLiveMatchState(next, teamsById, tournament.pitchType);
    finishMatchInstantly(matchState);
    const result = buildFinalMatchResult(matchState);
    applyCompletedMatchToTournament(tournament, result);
  }
  return tournament;
}

export function simulateAllRemainingPlayoffFixtures(tournament, teamsById) {
  while (tournament.stage === 'PLAYOFFS') {
    const next = getNextPlayableFixture(tournament);
    if (!next) break;
    const matchState = createLiveMatchState(next, teamsById, tournament.pitchType);
    finishMatchInstantly(matchState);
    const result = buildFinalMatchResult(matchState);
    applyCompletedMatchToTournament(tournament, result);
  }
  return tournament;
}

export function serializeTournament(tournament, liveMatch = null) {
  if (!tournament) return null;
  return {
    stage: tournament.stage,
    pitchType: tournament.pitchType,
    standings: tournament.standings,
    leagueFixtures: tournament.leagueFixtures,
    playoffFixtures: tournament.playoffFixtures,
    completedMatches: tournament.completedMatches,
    nextFixture: getNextPlayableFixture(tournament),
    liveMatch: liveMatch ? serializeLiveMatch(liveMatch) : null,
    orangeCap: tournament.orangeCap,
    purpleCap: tournament.purpleCap,
    mvpAward: tournament.mvpAward,
    orangeLeaderboard: tournament.orangeLeaderboard,
    purpleLeaderboard: tournament.purpleLeaderboard,
    mvpLeaderboard: tournament.mvpLeaderboard,
    champion: tournament.champion,
    championMargin: tournament.championMargin,
    awards: tournament.awards
  };
}

export function buildLeagueResultCompatibility(tournament) {
  if (!tournament) return null;
  return {
    standings: tournament.standings,
    matches: tournament.completedMatches,
    champion: tournament.champion || tournament.standings[0] || null,
    awards: tournament.awards,
    orangeCap: tournament.orangeCap,
    purpleCap: tournament.purpleCap,
    mvpAward: tournament.mvpAward
  };
}
