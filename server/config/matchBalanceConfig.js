/**
 * Central Match Balance Configuration
 * Live "Settled vs. Pressure" Momentum System (replaces static 3-way personality triangle).
 */

export const MATCH_BALANCE_CONFIG = {
  momentum: {
    // Hard safety cap on combined momentum adjustments per delivery (±10%)
    maxCombinedDelta: 0.10,

    // Batter Live Form (resets on dismissal)
    batter: {
      freshMaxBalls: 4,
      settledMinBalls: 12,
      settledRecentWindow: 8,
      settledRecentBoundaries: 2,
      modifiers: {
        FRESH: {
          wicketMult: 1.06,
          boundaryMult: 0.96,
          dotMult: 1.05,
          // Halve FRESH wicket penalty when facing a pure BAT/WK part-timer
          partTimerWicketPenaltyScale: 0.5
        },
        GETTING_IN: {
          wicketMult: 1.0,
          boundaryMult: 1.0,
          dotMult: 1.0
        },
        SETTLED: {
          wicketMult: 0.95,
          boundaryMult: 1.06,
          dotMult: 0.95
        }
      }
    },

    // Bowler Live Spell State (rolling last 6 legal balls; priority HOT_HAND > UNDER_ATTACK > PRESSURE > STEADY)
    bowler: {
      rollingWindowLegalBalls: 6,
      hotHandMinWickets: 1,
      hotHandMaxRuns: 15, // strictly < 16 runs in last 6 legal balls
      underAttackMinRuns: 14, // >= 14 runs in last 6 legal balls OR previous completed over
      pressureMinDots: 3,
      pressureMaxEcon: 6.5,
      pressureMinLegalBalls: 12,
      modifiers: {
        HOT_HAND: {
          wicketMult: 1.07,
          boundaryMult: 0.96,
          dotMult: 1.03,
          extraRiskMult: 1.0
        },
        UNDER_ATTACK: {
          wicketMult: 0.94,
          boundaryMult: 1.06,
          dotMult: 0.96,
          extraRiskMult: 1.10
        },
        PRESSURE: {
          wicketMult: 1.04,
          boundaryMult: 0.95,
          dotMult: 1.06,
          extraRiskMult: 1.0
        },
        STEADY: {
          wicketMult: 1.0,
          boundaryMult: 1.0,
          dotMult: 1.0,
          extraRiskMult: 1.0
        }
      }
    },

    // Matchup Edge UI summary bounds
    matchupEdge: {
      maxDeltaPct: 25,
      evenThresholdPct: 2,
      maxFactors: 3
    }
  }
};
