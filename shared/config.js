// Shared game rules & tuning. Imported by both the server and the browser client.

export const NET = {
  tickRate: 20,
  snapshotRate: 20,
  maxPlayers: 5,
  maxRooms: 64,
  interpolationDelay: 100, // ms client-side buffer for remote players
};

export const MATCH = {
  targetKills: 30,
  durationMs: 10 * 60 * 1000,
  respawnMs: 3000,
  endScreenMs: 9000,
  spawnProtectionMs: 2400,
};

export const PLAYER = {
  eyeHeight: 1.62,
  crouchEyeHeight: 1.08,
  radius: 0.36,
  height: 1.78,
  crouchHeight: 1.2,
  stepHeight: 0.56,
  walkSpeed: 5.2,
  sprintSpeed: 7.0,
  crouchSpeed: 2.6,
  adsSpeed: 3.1,
  accel: 55,
  airAccel: 12,
  friction: 9.5,
  jumpVelocity: 5.35,
  gravity: 19.5,
  maxHealth: 100,
};

export const HEAD_MULTIPLIER = 2;

// ---------------------------------------------------------------------------
// Weapons
// damage       base damage per bullet / pellet (before headshot multiplier)
// rpm          rounds per minute
// spread       radians of cone (hip / ads)
// recoil       vertical & horizontal kick applied to aim (radians)
// ---------------------------------------------------------------------------
export const WEAPONS = {
  vx9: {
    id: 'vx9',
    name: 'VX-9',
    codename: 'HAVOC',
    cls: 'AR',
    slot: 1,
    description: '균형 잡힌 주력 소총. 중거리 교전에 최적.',
    damage: 30,
    headMul: HEAD_MULTIPLIER,
    rpm: 650,
    mag: 30,
    reserve: 150,
    reloadTime: 2.15,
    auto: true,
    pellets: 1,
    spreadHip: 0.021,
    spreadAds: 0.0035,
    spreadMove: 0.045,
    spreadAir: 0.09,
    spreadGrow: 0.0038,
    spreadMax: 0.075,
    recoilV: 0.0105,
    recoilH: 0.0042,
    recoilRecover: 7.5,
    adsZoom: 1.55,
    adsFov: 54,
    falloffStart: 34,
    falloffEnd: 90,
    falloffMin: 0.72,
    muzzleOffset: [0.0, -0.06, -0.62],
    switchTime: 0.5,
    sound: 'rifle',
    color: '#f7d9a4',
    killReward: 100,
  },
  k7: {
    id: 'k7',
    name: 'K-7',
    codename: 'WASP',
    cls: 'SMG',
    slot: 1,
    description: '초당 15발의 근접 화력. 빠른 기동과 압박에 특화.',
    damage: 21,
    headMul: HEAD_MULTIPLIER,
    rpm: 900,
    mag: 32,
    reserve: 192,
    reloadTime: 1.85,
    auto: true,
    pellets: 1,
    spreadHip: 0.028,
    spreadAds: 0.008,
    spreadMove: 0.035,
    spreadAir: 0.085,
    spreadGrow: 0.0032,
    spreadMax: 0.085,
    recoilV: 0.0072,
    recoilH: 0.0048,
    recoilRecover: 9,
    adsZoom: 1.35,
    adsFov: 60,
    falloffStart: 18,
    falloffEnd: 46,
    falloffMin: 0.6,
    muzzleOffset: [0.0, -0.055, -0.48],
    switchTime: 0.4,
    sound: 'smg',
    color: '#ffe6b0',
    killReward: 100,
  },
  sg12: {
    id: 'sg12',
    name: 'SG-12',
    codename: 'BRUTE',
    cls: 'SG',
    slot: 1,
    description: '근거리에서 압도적인 펌프액션 산탄총. 헤드샷은 즉사급.',
    damage: 14,
    headMul: HEAD_MULTIPLIER,
    rpm: 78,
    mag: 6,
    reserve: 36,
    reloadTime: 3.0,
    auto: false,
    pellets: 8,
    spreadHip: 0.062,
    spreadAds: 0.042,
    spreadMove: 0.012,
    spreadAir: 0.03,
    spreadGrow: 0,
    spreadMax: 0.09,
    recoilV: 0.032,
    recoilH: 0.008,
    recoilRecover: 5,
    adsZoom: 1.18,
    adsFov: 66,
    falloffStart: 8,
    falloffEnd: 30,
    falloffMin: 0.3,
    muzzleOffset: [0.0, -0.06, -0.66],
    switchTime: 0.62,
    sound: 'shotgun',
    color: '#ffca8a',
    killReward: 100,
  },
  p19: {
    id: 'p19',
    name: 'P-19',
    codename: 'SIDEARM',
    cls: 'PISTOL',
    slot: 2,
    description: '신뢰할 수 있는 보조 무기. 정확하고 빠른 재장전.',
    damage: 32,
    headMul: HEAD_MULTIPLIER,
    rpm: 380,
    mag: 15,
    reserve: 90,
    reloadTime: 1.65,
    auto: false,
    pellets: 1,
    spreadHip: 0.019,
    spreadAds: 0.0055,
    spreadMove: 0.04,
    spreadAir: 0.08,
    spreadGrow: 0.006,
    spreadMax: 0.07,
    recoilV: 0.017,
    recoilH: 0.006,
    recoilRecover: 8,
    adsZoom: 1.25,
    adsFov: 62,
    falloffStart: 22,
    falloffEnd: 55,
    falloffMin: 0.65,
    muzzleOffset: [0.0, -0.05, -0.4],
    switchTime: 0.3,
    sound: 'pistol',
    color: '#ffe3ab',
    killReward: 100,
  },
};

export const LOADOUT_PRIMARIES = ['vx9', 'k7', 'sg12'];
export const SECONDARY = 'p19';

export function weaponForSlot(primaryId, slot) {
  if (slot === 2) return WEAPONS[SECONDARY];
  return WEAPONS[primaryId] || WEAPONS.vx9;
}

export const BOT_NAMES = [
  'VIPER', 'RAZOR', 'ECHO', 'GHOST', 'SABLE', 'NOMAD', 'CIPHER', 'WRAITH',
  'TALON', 'ONYX', 'HEX', 'NOVA', 'RIFT', 'SLATE', 'KILO', 'ZERO',
];

export const CHAT_MAX_LEN = 120;
