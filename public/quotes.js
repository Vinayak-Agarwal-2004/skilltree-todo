(function (global) {
  const ROAM = [
    'The cave you fear to enter holds the treasure you seek. — Joseph Campbell',
    'A jedi must have the deepest commitment, the most serious mind. — Yoda',
    'It is not the mountain we conquer, but ourselves. — Edmund Hillary',
    'Do. Or do not. There is no try. — Yoda',
    'The master has failed more times than the beginner has even tried.',
    'Discipline equals freedom. — Jocko Willink',
    'Focus is a matter of deciding what things you are not going to do. — John Carmack',
    'A goal without a plan is just a wish. — Antoine de Saint-Exupéry',
    'What we do in life echoes in eternity. — Maximus',
    'The journey of a thousand miles begins with one step. — Lao Tzu',
    'Absorb what is useful, discard what is useless. — Bruce Lee',
    'PRESS START TO CONTINUE',
    'INSERT COIN — UNLIMITED CONTINUES',
    'BONUS STAGE: ship something small today.',
    'NEW HIGH SCORE INCOMING',
    'Side quests are still quests.',
    'Grind today, glow tomorrow.',
    'Every boss was once a tutorial.',
    'XP is just hours in disguise.',
    'Unlock the next node. The tree is watching.',
  ];

  const CLEARED = [
    'TREE CLEARED — A new legend rises.',
    'ALL NODES UNLOCKED — The map is yours.',
    'PERFECT RUN — No prerequisites left behind.',
    'VICTORY — Press onward to the next dungeon.',
    'MASTERY ACHIEVED — Your shadow casts a longer one.',
    'WORLD COMPLETE — Continue?',
  ];

  function pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  global.Quotes = {
    random: () => pick(ROAM),
    cleared: () => pick(CLEARED),
  };
})(window);
