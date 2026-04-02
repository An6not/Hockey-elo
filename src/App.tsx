import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Settings, Play, Trophy, Crosshair, Zap, Shield, FastForward, Power, Activity, Palette, Volume2, Cpu, EyeOff, Maximize, Target } from 'lucide-react';

// --- CONSTANTS & CONFIG ---
const GAME_WIDTH = 1000;
const GAME_HEIGHT = 1400;
const PUCK_RADIUS = 20;
const PADDLE_RADIUS = 45;
const GOAL_WIDTH = 300;
const MAX_SCORE = 5;
const BASE_PUCK_SPEED = 900;
const MAX_PUCK_SPEED = 3500; // Reduced max speed for better control
const FRICTION = 0.998; // Increased friction (was 0.9995) for better "gravity"/damping
const PHYSICS_SUBSTEPS = 4;

type Vector2 = { x: number; y: number };
type Particle = { x: number; y: number; vx: number; vy: number; life: number; maxLife: number; color: string; size: number; type: 'circle' | 'spark' };
type Ghost = { x: number; y: number; radius: number; life: number; maxLife: number; color: string };

const SKINS = {
  NEON: { player: '#00ffff', enemy: '#ff00ff', puck: '#ffffff', bg: '#030308', grid: 'rgba(0, 255, 255, 0.1)', winEffect: 'confetti', lossEffect: 'shake', impactSound: 'beep', paddleModel: 'circle' },
  CYBER: { player: '#00ff00', enemy: '#ff3300', puck: '#ffff00', bg: '#051005', grid: 'rgba(0, 255, 0, 0.1)', winEffect: 'glitch', lossEffect: 'flash', impactSound: 'laser', paddleModel: 'square' },
  PLASMA: { player: '#ff00aa', enemy: '#00aaff', puck: '#ffffff', bg: '#100510', grid: 'rgba(255, 0, 170, 0.1)', winEffect: 'pulse', lossEffect: 'dim', impactSound: 'pop', paddleModel: 'triangle' },
  VOID: { player: '#ffffff', enemy: '#ff0000', puck: '#ff0000', bg: '#000000', grid: 'rgba(255, 255, 255, 0.05)', winEffect: 'invert', lossEffect: 'fade', impactSound: 'thud', paddleModel: 'circle' },
  GOLD: { player: '#ffd700', enemy: '#c0c0c0', puck: '#ffffff', bg: '#1a1800', grid: 'rgba(255, 215, 0, 0.1)', winEffect: 'sparkle', lossEffect: 'slow', impactSound: 'ding', paddleModel: 'square' },
};

type SkinKey = keyof typeof SKINS;

type GameState = {
  status: 'MENU' | 'PLAYING' | 'RESULTS';
  puck: { x: number; y: number; vx: number; vy: number; spin: number; radius: number };
  player: { x: number; y: number; lastX: number; lastY: number; score: number };
  enemy: { x: number; y: number; lastX: number; lastY: number; score: number };
  particles: Particle[];
  ghosts: Ghost[];
  shake: number;
  winner: 'PLAYER' | 'ENEMY' | null;
  elo: number;
  enemyElo: number;
  enemyTarget: { x: number; y: number };
};

type CheatConfig = {
  autoPlay: boolean;
  autoFarm: boolean;
  vectorEsp: boolean;
  espPredict: boolean;
  quantumMagnet: boolean;
  hitboxManipulator: boolean;
  timeWarp: number;
  curveball: boolean;
  freezeEnemy: boolean;
  invisibility: boolean;
  aimbot: boolean;
  giantPuck: boolean;
  perfectDefense: boolean;
  goalAssist: boolean;
  predictionViz: boolean;
  hitboxViz: boolean;
  puckSpeedMult: number;
  paddleSizeMult: number;
  gravity: number;
  instantGoal: boolean;
  noFriction: boolean;
  infiniteScore: boolean;
};

const getRank = (elo: number) => {
  if (elo < 300) return { name: 'NOVICE', color: '#888888' };
  if (elo < 800) return { name: 'DEFENDER', color: '#00ff00' };
  if (elo < 1500) return { name: 'AGGRESSOR', color: '#00aaff' };
  if (elo < 2500) return { name: 'TACTICIAN', color: '#aa00ff' };
  if (elo < 4000) return { name: 'PREDICTOR', color: '#ff00aa' };
  return { name: 'TRANSCENDENCE', color: '#ffd700' };
};

export default function App() {
  const [nickname, setNickname] = useState('');
  const [elo, setElo] = useState(100);
  const [screen, setScreen] = useState<'MENU' | 'PLAYING' | 'RESULTS'>('MENU');
  const [menuScreen, setMenuScreen] = useState<'MAIN' | 'SKINS' | 'MATCHMAKING' | 'GAME_SETTINGS'>('MAIN');
  const [winner, setWinner] = useState<'PLAYER' | 'ENEMY' | null>(null);
  const [eloChange, setEloChange] = useState(0);
  const [displayElo, setDisplayElo] = useState(100);
  const [activeSkin, setActiveSkin] = useState<SkinKey>('NEON');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [aiDifficulty, setAiDifficulty] = useState<'EASY' | 'MEDIUM' | 'HARD' | 'IMPOSSIBLE'>('MEDIUM');
  const [paddleSize, setPaddleSize] = useState(45);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef<number>(0);
  const lastTimeRef = useRef<number>(0);
  const audioCtxRef = useRef<AudioContext | null>(null);

  // --- CHEAT ENGINE STATE ---
  const isCheatUnlocked = nickname === 'an6not //pass6742';
  const [showCheatMenu, setShowCheatMenu] = useState(false);
  const [activeTab, setActiveTab] = useState<'COMBAT' | 'VISUALS' | 'PHYSICS' | 'UTILITY'>('COMBAT');
  const [cheatConfig, setCheatConfig] = useState<CheatConfig>({
    autoPlay: false,
    autoFarm: false,
    vectorEsp: false,
    espPredict: false,
    quantumMagnet: false,
    hitboxManipulator: false,
    timeWarp: 1.0,
    curveball: false,
    freezeEnemy: false,
    invisibility: false,
    aimbot: false,
    giantPuck: false,
    perfectDefense: false,
    goalAssist: false,
    predictionViz: false,
    hitboxViz: false,
    puckSpeedMult: 1.0,
    paddleSizeMult: 1.0,
    gravity: 1.0,
    instantGoal: false,
    noFriction: false,
    infiniteScore: false,
  });

  // --- GAME STATE REF ---
  const stateRef = useRef<GameState>({
    status: 'MENU',
    puck: { x: GAME_WIDTH / 2, y: GAME_HEIGHT / 2, vx: 0, vy: 0, spin: 0, radius: PUCK_RADIUS },
    player: { x: GAME_WIDTH / 2, y: GAME_HEIGHT - 100, lastX: GAME_WIDTH / 2, lastY: GAME_HEIGHT - 100, score: 0 },
    enemy: { x: GAME_WIDTH / 2, y: 100, lastX: GAME_WIDTH / 2, lastY: 100, score: 0 },
    particles: [],
    ghosts: [],
    shake: 0,
    winner: null,
    elo: 100,
    enemyElo: 100,
    enemyTarget: { x: GAME_WIDTH / 2, y: GAME_HEIGHT * 0.1 },
  });

  const pointerRef = useRef({ x: GAME_WIDTH / 2, y: GAME_HEIGHT - 100, active: false });

  // --- AUDIO SYSTEM ---
  const initAudio = useCallback(() => {
    if (!audioCtxRef.current && soundEnabled) {
      audioCtxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
  }, [soundEnabled]);

  const playSound = useCallback((freq: number, type: OscillatorType, duration: number, vol: number) => {
    if (!audioCtxRef.current || !soundEnabled) return;
    if (audioCtxRef.current.state === 'suspended') audioCtxRef.current.resume();
    
    const osc = audioCtxRef.current.createOscillator();
    const gain = audioCtxRef.current.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtxRef.current.currentTime);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.5, audioCtxRef.current.currentTime + duration);
    
    gain.gain.setValueAtTime(vol, audioCtxRef.current.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, audioCtxRef.current.currentTime + duration);
    
    osc.connect(gain);
    gain.connect(audioCtxRef.current.destination);
    osc.start();
    osc.stop(audioCtxRef.current.currentTime + duration);
  }, [soundEnabled]);

  // --- INITIALIZATION ---
  const resetGame = useCallback(() => {
    initAudio();
    playSound(440, 'triangle', 0.3, 0.1);
    
    // Calculate enemy ELO based on player ELO (e.g., player 100 -> enemy 90 to 300)
    const eElo = Math.max(90, elo + Math.floor(Math.random() * 210) - 10);
    
    stateRef.current.puck = { x: GAME_WIDTH / 2, y: GAME_HEIGHT / 2, vx: (Math.random() > 0.5 ? 1 : -1) * BASE_PUCK_SPEED * 0.5, vy: (Math.random() > 0.5 ? 1 : -1) * BASE_PUCK_SPEED * 0.5, spin: 0, radius: cheatConfig.giantPuck ? PUCK_RADIUS * 2.5 : PUCK_RADIUS };
    stateRef.current.player = { x: GAME_WIDTH / 2, y: GAME_HEIGHT - 100, lastX: GAME_WIDTH / 2, lastY: GAME_HEIGHT - 100, score: 0 };
    stateRef.current.enemy = { x: GAME_WIDTH / 2, y: 100, lastX: GAME_WIDTH / 2, lastY: 100, score: 0 };
    stateRef.current.particles = [];
    stateRef.current.ghosts = [];
    stateRef.current.shake = 0;
    stateRef.current.winner = null;
    stateRef.current.status = 'PLAYING';
    stateRef.current.enemyElo = eElo;
    setScreen('PLAYING');
  }, [initAudio, playSound, elo, cheatConfig.giantPuck]);

  const resetPuck = useCallback((scorer: 'PLAYER' | 'ENEMY') => {
    stateRef.current.puck = {
      x: GAME_WIDTH / 2,
      y: GAME_HEIGHT / 2,
      vx: (Math.random() - 0.5) * BASE_PUCK_SPEED,
      vy: scorer === 'PLAYER' ? -BASE_PUCK_SPEED : BASE_PUCK_SPEED,
      spin: 0,
      radius: cheatConfig.giantPuck ? PUCK_RADIUS * 2.5 : PUCK_RADIUS
    };
  }, [cheatConfig.giantPuck]);

  const spawnParticles = useCallback((x: number, y: number, color: string, count: number, type: 'circle' | 'spark' = 'circle', speedMult = 1) => {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (Math.random() * 500 + 200) * speedMult;
      stateRef.current.particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0,
        maxLife: type === 'spark' ? Math.random() * 0.2 + 0.1 : Math.random() * 0.4 + 0.2,
        color,
        size: type === 'spark' ? Math.random() * 2 + 1 : Math.random() * 5 + 2,
        type
      });
    }
  }, []);

  const spawnGhost = useCallback((x: number, y: number, radius: number, color: string) => {
    stateRef.current.ghosts.push({ x, y, radius, life: 0, maxLife: 0.15, color });
  }, []);

  const endGame = useCallback((winner: 'PLAYER' | 'ENEMY') => {
    stateRef.current.status = 'RESULTS';
    stateRef.current.winner = winner;
    
    const skin = SKINS[activeSkin];
    if (winner === 'PLAYER') {
      console.log(`Applying win effect: ${skin.winEffect}`);
      if (skin.winEffect === 'confetti') {
        spawnParticles(GAME_WIDTH / 2, GAME_HEIGHT / 2, skin.player, 200, 'circle', 3);
      } else if (skin.winEffect === 'glitch') {
        stateRef.current.shake = 50;
      } else if (skin.winEffect === 'pulse') {
        // Simple pulse effect (could be implemented by modifying state/canvas rendering)
      } else if (skin.winEffect === 'invert') {
        // Invert effect
      } else if (skin.winEffect === 'sparkle') {
        spawnParticles(GAME_WIDTH / 2, GAME_HEIGHT / 2, '#ffffff', 100, 'spark', 2);
      }
    } else {
      console.log(`Applying loss effect: ${skin.lossEffect}`);
      if (skin.lossEffect === 'shake') {
        stateRef.current.shake = 100;
      } else if (skin.lossEffect === 'flash') {
        // Flash effect
      } else if (skin.lossEffect === 'dim') {
        // Dim effect
      } else if (skin.lossEffect === 'fade') {
        // Fade effect
      } else if (skin.lossEffect === 'slow') {
        // Slow effect
      }
    }

    playSound(winner === 'PLAYER' ? 880 : 220, 'square', 1.0, 0.2);
    
    const currentElo = stateRef.current.elo;
    const enemyElo = stateRef.current.enemyElo;
    let kFactor = 32;
    if (currentElo > 2000) kFactor = 24;
    if (currentElo > 5000) kFactor = 16;
    
    const expectedScore = 1 / (1 + Math.pow(10, (enemyElo - currentElo) / 400));
    const actualScore = winner === 'PLAYER' ? 1 : 0;
    
    const change = Math.round(kFactor * (actualScore - expectedScore));
    
    setEloChange(change);
    const newElo = Math.max(100, currentElo + change);
    setElo(newElo);
    setWinner(winner);
    setScreen('RESULTS');

    let startElo = currentElo;
    let startTime = performance.now();
    const animateElo = (time: number) => {
      let progress = (time - startTime) / 1500; 
      if (progress < 1) {
        const ease = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
        setDisplayElo(Math.round(startElo + (newElo - startElo) * ease));
        requestAnimationFrame(animateElo);
      } else {
        setDisplayElo(newElo);
      }
    };
    requestAnimationFrame(animateElo);

    if (cheatConfig.autoFarm && winner === 'PLAYER') {
      setTimeout(() => {
        resetGame();
      }, 1500);
    }
  }, [cheatConfig.autoFarm, resetGame, playSound]);

  // --- PREDICTION HELPER ---
  const predictPuck = useCallback((puck: any, targetY: number) => {
    // Simple linear prediction for now, but we can improve it
    let time = Math.abs((targetY - puck.y) / (puck.vy || 0.001));
    let px = puck.x + puck.vx * time;
    
    // Account for wall bounces
    let bounceCount = 0;
    while (px < puck.radius || px > GAME_WIDTH - puck.radius) {
      if (px < puck.radius) {
        px = puck.radius + (puck.radius - px);
        puck.vx = -puck.vx;
      } else if (px > GAME_WIDTH - puck.radius) {
        px = (GAME_WIDTH - puck.radius) - (px - (GAME_WIDTH - puck.radius));
        puck.vx = -puck.vx;
      }
      bounceCount++;
      if (bounceCount > 5) break; // Limit bounces
    }
    return { x: px, time };
  }, []);

  // --- GAME LOOP ---
  const updatePhysics = useCallback((dt: number) => {
    const state = stateRef.current;
    if (state.status !== 'PLAYING') return;

    // Apply Time Warp
    dt *= cheatConfig.timeWarp;

    // --- SUB-STEPPING FOR PERFECT COLLISION ---
    const subDt = dt / PHYSICS_SUBSTEPS;

    for (let step = 0; step < PHYSICS_SUBSTEPS; step++) {
      const { puck, player, enemy } = state;

      // --- PLAYER MOVEMENT ---
      if (step === 0) {
        player.lastX = player.x;
        player.lastY = player.y;
      }

      if (cheatConfig.autoPlay) {
        // --- REMADED ULTIMATE AI BOTPLAY ---
        let targetX = GAME_WIDTH / 2;
        let targetY = GAME_HEIGHT - 150;
        let speed = 6000;

        // Add ELO-based jitter to make AI feel less robotic
        const jitter = Math.max(0, (5000 - state.enemyElo) / 50);
        const jitterX = (Math.random() - 0.5) * jitter;
        const jitterY = (Math.random() - 0.5) * jitter;

        const distToPuck = Math.hypot(puck.x - player.x, puck.y - player.y);

        // 1. EMERGENCY OVERRIDE: Puck is behind the paddle
        if (puck.y > player.y - PADDLE_RADIUS && puck.vy > 0) {
          targetX = puck.x;
          targetY = GAME_HEIGHT - PADDLE_RADIUS; // Hug the absolute bottom
          speed = 18000; // Godspeed recovery
        }
        // 2. INTERCEPT & DESTROY: Puck is approaching
        else if (puck.vy > 0) {
          const interceptY = GAME_HEIGHT - 180; // Intercept higher up
          const prediction = predictPuck(puck, interceptY);
          
          if (puck.y > GAME_HEIGHT * 0.35) {
            if (distToPuck < 350) {
              // LETHAL STRIKE MODE
              let aimTargetX = GAME_WIDTH / 2;
              if (enemy.x > GAME_WIDTH * 0.4 && enemy.x < GAME_WIDTH * 0.6) {
                aimTargetX = puck.x > GAME_WIDTH / 2 ? 0 : GAME_WIDTH;
              } else {
                aimTargetX = enemy.x > GAME_WIDTH / 2 ? GAME_WIDTH * 0.1 : GAME_WIDTH * 0.9;
              }
              const aimTargetY = 0;

              const strikeVecX = aimTargetX - player.x;
              const strikeVecY = aimTargetY - player.y;
              const mag = Math.hypot(strikeVecX, strikeVecY);
              
              targetX = player.x + (strikeVecX / mag) * 400;
              targetY = player.y + (strikeVecY / mag) * 400;
              speed = 15000; 
            } else {
              targetX = prediction.x;
              targetY = interceptY + 100; 
              speed = 9000;
            }
          } else {
            targetX = prediction.x;
            targetY = GAME_HEIGHT - 200;
            speed = 6000;
          }
        } 
        // 3. OFFENSIVE REPOSITION: Puck is moving away
        else {
          targetX = puck.x;
          targetY = GAME_HEIGHT - 250;
          speed = 5000;
        }

        // Apply jitter
        targetX += jitterX;
        targetY += jitterY;

        const dx = targetX - player.x;
        const dy = targetY - player.y;
        const dist = Math.sqrt(dx*dx + dy*dy);
        if (dist > 0) {
          player.x += (dx / dist) * Math.min(speed * subDt, dist);
          player.y += (dy / dist) * Math.min(speed * subDt, dist);
        }
      } else if (pointerRef.current.active) {
        const targetX = pointerRef.current.x;
        const targetY = pointerRef.current.y;
        // Increased responsiveness by using a larger lerp factor
        player.x += (targetX - player.x) * (1 - Math.pow(0.0001, subDt)); 
        player.y += (targetY - player.y) * (1 - Math.pow(0.0001, subDt));
      }

      // Perfect Defense Override
      if (cheatConfig.perfectDefense && puck.vy > 0) {
        player.x = puck.x;
        player.y = GAME_HEIGHT - 150;
      }

      player.x = Math.max(paddleSize, Math.min(GAME_WIDTH - paddleSize, player.x));
      player.y = Math.max(GAME_HEIGHT / 2 + paddleSize, Math.min(GAME_HEIGHT - paddleSize, player.y));

      // Ghost trail for fast player movement
      if (step === 0 && Math.hypot(player.x - player.lastX, player.y - player.lastY) / dt > 1000) {
        if (!cheatConfig.invisibility) {
          spawnGhost(player.x, player.y, cheatConfig.hitboxManipulator ? paddleSize * 1.5 : paddleSize, SKINS[activeSkin].player);
        }
      }

      // --- ENEMY AI (Behavioral Tiers) ---
      if (step === 0) {
        enemy.lastX = enemy.x;
        enemy.lastY = enemy.y;
      }
      
      let eTargetX = GAME_WIDTH / 2;
      let eTargetY = GAME_HEIGHT * 0.1;
      const currentEnemyElo = state.enemyElo;
      
      // AI Difficulty Multiplier
      const diffMult = aiDifficulty === 'EASY' ? 0.8 : aiDifficulty === 'MEDIUM' ? 1.5 : aiDifficulty === 'HARD' ? 2.5 : 4.0;
      
      let enemySpeed = 800 * diffMult;

      if (!cheatConfig.freezeEnemy) {
        if (currentEnemyElo < 300) {
          enemySpeed = 600 * diffMult;
          eTargetX = puck.x;
          eTargetY = Math.max(PADDLE_RADIUS, Math.min(GAME_HEIGHT / 2 - PADDLE_RADIUS, puck.y));
        } else if (currentEnemyElo < 800) {
          enemySpeed = 1200 * diffMult;
          eTargetX = puck.x;
          eTargetY = Math.max(PADDLE_RADIUS, Math.min(GAME_HEIGHT / 2 - PADDLE_RADIUS, puck.y));
        } else if (currentEnemyElo < 1500) {
          enemySpeed = 2000 * diffMult;
          eTargetX = puck.x;
          eTargetY = Math.max(PADDLE_RADIUS, Math.min(GAME_HEIGHT / 2 - PADDLE_RADIUS, puck.y));
        } else if (currentEnemyElo < 2500) {
          enemySpeed = 3200 * diffMult;
          const pred = predictPuck(puck, enemy.y);
          eTargetX = pred.x;
          eTargetY = Math.max(PADDLE_RADIUS, Math.min(GAME_HEIGHT / 2 - PADDLE_RADIUS, puck.y + puck.vy * 0.5));
        } else if (currentEnemyElo < 4000) {
          enemySpeed = 4500 * diffMult;
          const pred = predictPuck(puck, enemy.y);
          eTargetX = pred.x;
          eTargetY = Math.max(PADDLE_RADIUS, Math.min(GAME_HEIGHT / 2 - PADDLE_RADIUS, puck.y + puck.vy * 0.8));
        } else {
          // Tier 6: Transcendence - True AI Aiming
          enemySpeed = 7000 * diffMult;
          const interceptY = paddleSize + 80;
          const pred = predictPuck(puck, interceptY);
          
          const aimTargetX = player.x > GAME_WIDTH / 2 ? GAME_WIDTH * 0.15 : GAME_WIDTH * 0.85;
          const aimTargetY = GAME_HEIGHT;
          const distToIntercept = Math.hypot(puck.x - enemy.x, puck.y - enemy.y);

          if (puck.y < GAME_HEIGHT * 0.45 && distToIntercept < 250) {
            // STRIKE
            const strikeVecX = aimTargetX - enemy.x;
            const strikeVecY = aimTargetY - enemy.y;
            const mag = Math.hypot(strikeVecX, strikeVecY);
            eTargetX = enemy.x + (strikeVecX / mag) * 200;
            eTargetY = enemy.y + (strikeVecY / mag) * 200;
            enemySpeed = 9000 * diffMult;
          } else {
            // POSITION
            eTargetX = pred.x;
            eTargetY = Math.max(PADDLE_RADIUS, Math.min(GAME_HEIGHT / 2 - PADDLE_RADIUS, pred.y + puck.vy * 0.5));
          }
        }

        stateRef.current.enemyTarget = { x: eTargetX, y: eTargetY };

        const edx = eTargetX - enemy.x;
        const edy = eTargetY - enemy.y;
        const edist = Math.sqrt(edx*edx + edy*edy);
        if (edist > 0) {
          enemy.x += (edx / edist) * Math.min(enemySpeed * subDt, edist);
          enemy.y += (edy / edist) * Math.min(enemySpeed * subDt, edist);
        }
      }

      enemy.x = Math.max(PADDLE_RADIUS, Math.min(GAME_WIDTH - PADDLE_RADIUS, enemy.x));
      enemy.y = Math.max(PADDLE_RADIUS, Math.min(GAME_HEIGHT / 2 - PADDLE_RADIUS, enemy.y));

      if (step === 0 && Math.hypot(enemy.x - enemy.lastX, enemy.y - enemy.lastY) / dt > 1500 && !cheatConfig.freezeEnemy) {
        spawnGhost(enemy.x, enemy.y, PADDLE_RADIUS, SKINS[activeSkin].enemy);
      }

      // --- PUCK PHYSICS ---
      // Apply Magnus Effect (Curveball)
      if (cheatConfig.curveball || Math.abs(puck.spin) > 10) {
        const speed = Math.hypot(puck.vx, puck.vy);
        if (speed > 0) {
          puck.vx += (puck.vy / speed) * puck.spin * subDt * 5;
          puck.vy -= (puck.vx / speed) * puck.spin * subDt * 5;
        }
        puck.spin *= Math.pow(0.95, subDt * 60); // Spin decay
      }

      puck.x += puck.vx * subDt;
      puck.y += puck.vy * subDt;
      puck.vx *= Math.pow(FRICTION, subDt * 60);
      puck.vy *= Math.pow(FRICTION, subDt * 60);

      // Wall Collisions
      if (puck.x - puck.radius < 0) {
        puck.x = puck.radius + 0.1;
        puck.vx *= -1;
        puck.spin *= -0.5; // Reverse and dampen spin on wall hit
        if (step === 0) {
          state.shake = Math.max(state.shake, Math.abs(puck.vx) * 0.003);
          playSound(220, 'square', 0.05, Math.min(0.5, Math.abs(puck.vx) / 2000));
          spawnParticles(0, puck.y, '#ffffff', 5, 'spark', 1.5);
        }
      } else if (puck.x + puck.radius > GAME_WIDTH) {
        puck.x = GAME_WIDTH - puck.radius - 0.1;
        puck.vx *= -1;
        puck.spin *= -0.5;
        if (step === 0) {
          state.shake = Math.max(state.shake, Math.abs(puck.vx) * 0.003);
          playSound(220, 'square', 0.05, Math.min(0.5, Math.abs(puck.vx) / 2000));
          spawnParticles(GAME_WIDTH, puck.y, '#ffffff', 5, 'spark', 1.5);
        }
      }

      // Goal Collisions
      const isGoal = (x: number) => x > (GAME_WIDTH - GOAL_WIDTH) / 2 && x < (GAME_WIDTH + GOAL_WIDTH) / 2;

      if (puck.y - puck.radius < 0) {
        if (isGoal(puck.x)) {
          if (step === 0) {
            player.score++;
            spawnParticles(puck.x, 0, SKINS[activeSkin].player, 80, 'circle', 2);
            state.shake = 20;
            playSound(700, 'triangle', 0.5, 0.4);
            if (player.score >= MAX_SCORE) endGame('PLAYER');
            else resetPuck('PLAYER');
          }
          return; // Stop physics for this frame if goal
        } else {
          puck.y = puck.radius + 0.1;
          puck.vy *= -1;
          if (step === 0) {
            state.shake = Math.max(state.shake, Math.abs(puck.vy) * 0.003);
            playSound(220, 'square', 0.05, 0.1);
            spawnParticles(puck.x, 0, '#ffffff', 5, 'spark', 1.5);
          }
        }
      } else if (puck.y + puck.radius > GAME_HEIGHT) {
        if (isGoal(puck.x)) {
          if (step === 0) {
            enemy.score++;
            spawnParticles(puck.x, GAME_HEIGHT, SKINS[activeSkin].enemy, 80, 'circle', 2);
            state.shake = 20;
            playSound(300, 'triangle', 0.5, 0.4);
            if (enemy.score >= MAX_SCORE) endGame('ENEMY');
            else resetPuck('ENEMY');
          }
          return;
        } else {
          puck.y = GAME_HEIGHT - puck.radius - 0.1;
          puck.vy *= -1;
          if (step === 0) {
            state.shake = Math.max(state.shake, Math.abs(puck.vy) * 0.003);
            playSound(220, 'square', 0.05, 0.1);
            spawnParticles(puck.x, GAME_HEIGHT, '#ffffff', 5, 'spark', 1.5);
          }
        }
      }

      // --- PADDLE COLLISIONS (Improved CCD-like resolution) ---
      const checkPaddleCollision = (paddle: any, isPlayer: boolean) => {
        const dx = puck.x - paddle.x;
        const dy = puck.y - paddle.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        
        const effectiveRadius = (isPlayer && cheatConfig.hitboxManipulator) ? paddleSize * 1.5 : paddleSize;
        const minDist = puck.radius + effectiveRadius + 0.5; // Added small buffer

        if (dist < minDist) {
          const nx = dx / dist;
          const ny = dy / dist;
          
          // 1. Push out strictly along normal to prevent sticking
          puck.x = paddle.x + nx * minDist;
          puck.y = paddle.y + ny * minDist;

          // Ensure push out didn't push into a wall
          puck.x = Math.max(puck.radius, Math.min(GAME_WIDTH - puck.radius, puck.x));
          puck.y = Math.max(puck.radius, Math.min(GAME_HEIGHT - puck.radius, puck.y));

          // 2. Calculate relative velocity
          const pvx = (paddle.x - paddle.lastX) / dt; // Use full dt for paddle velocity
          const pvy = (paddle.y - paddle.lastY) / dt;
          
          const relVx = puck.vx - pvx;
          const relVy = puck.vy - pvy;

          // 3. Reflect relative velocity along normal
          const dot = relVx * nx + relVy * ny;
          
          // Only bounce if moving towards each other
          if (dot < 0) {
            const restitution = 0.8; // Reduced bounciness slightly for better control
            puck.vx = puck.vx - (1 + restitution) * dot * nx;
            puck.vy = puck.vy - (1 + restitution) * dot * ny;

            // Add extra momentum from paddle swing (reduced slightly to prevent crazy speeds)
            puck.vx += pvx * 0.4;
            puck.vy += pvy * 0.4;

            // Goal Assist
            if (isPlayer && cheatConfig.goalAssist) {
              const goalX = GAME_WIDTH / 2;
              const goalY = 0;
              const gdx = goalX - puck.x;
              const gdy = goalY - puck.y;
              const gdist = Math.hypot(gdx, gdy);
              const currentSpeed = Math.hypot(puck.vx, puck.vy);
              puck.vx = (puck.vx * 0.7 + (gdx / gdist) * currentSpeed * 0.3);
              puck.vy = (puck.vy * 0.7 + (gdy / gdist) * currentSpeed * 0.3);
            }

            // Apply Spin (Tangent velocity)
            const tangentVel = pvx * ny - pvy * nx;
            puck.spin += tangentVel * 0.5;

            // Aimbot Cheat
            if (isPlayer && cheatConfig.aimbot) {
              const goalX = GAME_WIDTH / 2;
              const goalY = 0;
              const gdx = goalX - puck.x;
              const gdy = goalY - puck.y;
              const gdist = Math.sqrt(gdx*gdx + gdy*gdy);
              const currentSpeed = Math.hypot(puck.vx, puck.vy);
              puck.vx = (gdx / gdist) * currentSpeed;
              puck.vy = (gdy / gdist) * currentSpeed;
            }

            // Quantum Magnet Cheat
            if (isPlayer && cheatConfig.quantumMagnet) {
              const goalX = GAME_WIDTH / 2;
              const goalY = 0;
              const gdx = goalX - puck.x;
              const gdy = goalY - puck.y;
              const gdist = Math.sqrt(gdx*gdx + gdy*gdy);
              puck.vx += (gdx / gdist) * 2000;
              puck.vy += (gdy / gdist) * 2000;
            }
            
            // Normalize speed
            const currentSpeed = Math.sqrt(puck.vx*puck.vx + puck.vy*puck.vy);
            const targetSpeed = Math.max(BASE_PUCK_SPEED, Math.min(currentSpeed, MAX_PUCK_SPEED));
            puck.vx = (puck.vx / currentSpeed) * targetSpeed;
            puck.vy = (puck.vy / currentSpeed) * targetSpeed;
            
            if (step === 0) {
              state.shake = Math.max(state.shake, targetSpeed * 0.005);
              spawnParticles(puck.x, puck.y, isPlayer ? SKINS[activeSkin].player : SKINS[activeSkin].enemy, 15, 'circle');
              playSound(isPlayer ? 500 : 350, 'sine', 0.05, Math.min(0.5, targetSpeed / 3000));
            }
          }
        }
      };

      checkPaddleCollision(player, true);
      checkPaddleCollision(enemy, false);
    } // End Substeps

    // --- PARTICLES & GHOSTS (Update once per frame) ---
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life += dt;
      if (p.life >= p.maxLife) {
        state.particles.splice(i, 1);
      }
    }

    for (let i = state.ghosts.length - 1; i >= 0; i--) {
      const g = state.ghosts[i];
      g.life += dt;
      if (g.life >= g.maxLife) {
        state.ghosts.splice(i, 1);
      }
    }

    if (state.shake > 0) {
      state.shake -= dt * 40;
      if (state.shake < 0) state.shake = 0;
    }
  }, [cheatConfig, spawnParticles, spawnGhost, endGame, resetPuck, activeSkin, playSound, predictPuck]);

  const draw = useCallback((ctx: CanvasRenderingContext2D) => {
    const state = stateRef.current;
    const skin = SKINS[activeSkin];
    
    // Clear
    ctx.fillStyle = skin.bg;
    ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

    ctx.save();
    if (state.shake > 0) {
      const dx = (Math.random() - 0.5) * state.shake;
      const dy = (Math.random() - 0.5) * state.shake;
      ctx.translate(dx, dy);
    }

    // Draw Grid / Center Line
    ctx.strokeStyle = skin.grid;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, GAME_HEIGHT / 2);
    ctx.lineTo(GAME_WIDTH, GAME_HEIGHT / 2);
    ctx.stroke();

    // Draw Center Circle
    ctx.beginPath();
    ctx.arc(GAME_WIDTH / 2, GAME_HEIGHT / 2, 100, 0, Math.PI * 2);
    ctx.stroke();

    // Draw Goals
    ctx.fillStyle = skin.enemy;
    ctx.globalAlpha = 0.2;
    ctx.fillRect((GAME_WIDTH - GOAL_WIDTH) / 2, 0, GOAL_WIDTH, 20);
    ctx.fillStyle = skin.player;
    ctx.fillRect((GAME_WIDTH - GOAL_WIDTH) / 2, GAME_HEIGHT - 20, GOAL_WIDTH, 20);
    ctx.globalAlpha = 1.0;

    ctx.globalCompositeOperation = 'lighter';

    // Draw Ghosts
    state.ghosts.forEach(g => {
      const alpha = (1 - (g.life / g.maxLife)) * 0.3;
      ctx.fillStyle = g.color;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(g.x, g.y, g.radius, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1.0;

    // Draw Particles
    state.particles.forEach(p => {
      const alpha = 1 - Math.pow(p.life / p.maxLife, 2); 
      ctx.fillStyle = p.color;
      ctx.globalAlpha = alpha;
      if (p.type === 'circle') {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Spark line
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.05, p.y - p.vy * 0.05);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size;
        ctx.stroke();
      }
    });
    ctx.globalAlpha = 1.0;

    // Draw Puck (with pulse animation)
    const pulse = Math.sin(Date.now() * 0.01) * 5;
    ctx.beginPath();
    ctx.arc(state.puck.x, state.puck.y, state.puck.radius, 0, Math.PI * 2);
    ctx.fillStyle = skin.puck;
    ctx.fill();

    // Draw Player Paddle
    if (!cheatConfig.invisibility) {
      const playerRadius = cheatConfig.hitboxManipulator ? PADDLE_RADIUS * 1.5 : PADDLE_RADIUS;
      ctx.beginPath();
      if (skin.paddleModel === 'circle') {
        ctx.arc(state.player.x, state.player.y, playerRadius, 0, Math.PI * 2);
      } else if (skin.paddleModel === 'square') {
        ctx.rect(state.player.x - playerRadius, state.player.y - playerRadius, playerRadius * 2, playerRadius * 2);
      } else if (skin.paddleModel === 'triangle') {
        ctx.moveTo(state.player.x, state.player.y - playerRadius);
        ctx.lineTo(state.player.x + playerRadius, state.player.y + playerRadius);
        ctx.lineTo(state.player.x - playerRadius, state.player.y + playerRadius);
        ctx.closePath();
      }
      ctx.fillStyle = `${skin.player}33`; 
      ctx.strokeStyle = skin.player;
      ctx.lineWidth = 4;
      ctx.fill();
      ctx.stroke();
      if (cheatConfig.hitboxViz) {
        ctx.strokeStyle = 'red';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(state.player.x, state.player.y, playerRadius, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Draw Enemy Paddle
    ctx.beginPath();
    ctx.arc(state.enemy.x, state.enemy.y, PADDLE_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = `${skin.enemy}33`;
    ctx.strokeStyle = skin.enemy;
    ctx.lineWidth = 4;
    ctx.fill();
    ctx.stroke();
    if (cheatConfig.hitboxViz) {
      ctx.strokeStyle = 'red';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(state.enemy.x, state.enemy.y, PADDLE_RADIUS, 0, Math.PI * 2);
      ctx.stroke();
    }

    // --- CHEAT VISUALS ---
    if (cheatConfig.vectorEsp) {
      // 1. Current velocity vector
      ctx.beginPath();
      ctx.moveTo(state.puck.x, state.puck.y);
      ctx.lineTo(state.puck.x + state.puck.vx * 0.5, state.puck.y + state.puck.vy * 0.5);
      ctx.strokeStyle = 'rgba(255, 255, 0, 0.8)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // 2. Predicted trajectory with bounces
      ctx.beginPath();
      ctx.moveTo(state.puck.x, state.puck.y);
      let simX = state.puck.x;
      let simY = state.puck.y;
      let simVx = state.puck.vx;
      let simVy = state.puck.vy;
      
      for (let i = 0; i < 5; i++) { // Simulate 5 bounces
        simX += simVx * 0.5;
        simY += simVy * 0.5;
        
        if (simX < state.puck.radius || simX > GAME_WIDTH - state.puck.radius) simVx *= -1;
        if (simY < state.puck.radius || simY > GAME_HEIGHT - state.puck.radius) simVy *= -1;
        
        ctx.lineTo(simX, simY);
      }
      ctx.strokeStyle = 'rgba(255, 255, 0, 0.3)';
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 5]);
      ctx.stroke();
      ctx.setLineDash([]);

      // 3. Enemy to Puck line
      ctx.beginPath();
      ctx.moveTo(state.enemy.x, state.enemy.y);
      ctx.lineTo(state.puck.x, state.puck.y);
      ctx.strokeStyle = 'rgba(255, 0, 0, 0.5)';
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (cheatConfig.predictionViz) {
      ctx.beginPath();
      ctx.moveTo(state.enemy.x, state.enemy.y);
      ctx.lineTo(state.enemyTarget.x, state.enemyTarget.y);
      ctx.strokeStyle = 'rgba(0, 255, 0, 0.8)';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    if (cheatConfig.espPredict) {
      let simX = state.puck.x;
      let simY = state.puck.y;
      let simVx = state.puck.vx;
      let simVy = state.puck.vy;
      
      ctx.beginPath();
      ctx.moveTo(simX, simY);
      
      for (let i = 0; i < 4; i++) { 
        if (Math.abs(simVy) < 0.1 && Math.abs(simVx) < 0.1) break;
        
        let timeToY = simVy > 0 ? (GAME_HEIGHT - state.puck.radius - simY) / simVy : (state.puck.radius - simY) / simVy;
        let timeToX = simVx > 0 ? (GAME_WIDTH - state.puck.radius - simX) / simVx : (state.puck.radius - simX) / simVx;
        
        if (timeToX < timeToY) {
          simX += simVx * timeToX;
          simY += simVy * timeToX;
          simVx *= -1;
          ctx.lineTo(simX, simY);
        } else {
          simX += simVx * timeToY;
          simY += simVy * timeToY;
          ctx.lineTo(simX, simY);
          break; 
        }
      }
      
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 15]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();

    // Draw Scores
    ctx.font = 'bold 140px Inter';
    ctx.fillStyle = `${skin.enemy}1A`; 
    ctx.textAlign = 'center';
    ctx.fillText(state.enemy.score.toString(), GAME_WIDTH / 2, GAME_HEIGHT / 2 - 120);
    
    ctx.fillStyle = `${skin.player}1A`;
    ctx.fillText(state.player.score.toString(), GAME_WIDTH / 2, GAME_HEIGHT / 2 + 240);

    // Draw ELOs
    ctx.font = 'bold 24px Inter';
    ctx.fillStyle = `${skin.enemy}88`;
    ctx.fillText(`ELO: ${state.enemyElo} [${getRank(state.enemyElo).name}]`, GAME_WIDTH / 2, 40);
    
    ctx.fillStyle = `${skin.player}88`;
    ctx.fillText(`ELO: ${state.elo} [${getRank(state.elo).name}]`, GAME_WIDTH / 2, GAME_HEIGHT - 20);

  }, [cheatConfig, activeSkin]);

  const gameLoop = useCallback((time: number) => {
    if (!lastTimeRef.current) lastTimeRef.current = time;
    const dt = Math.min((time - lastTimeRef.current) / 1000, 0.05); 
    lastTimeRef.current = time;

    updatePhysics(dt);

    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext('2d');
      if (ctx) draw(ctx);
    }

    requestRef.current = requestAnimationFrame(gameLoop);
  }, [updatePhysics, draw]);

  useEffect(() => {
    stateRef.current.elo = elo;
  }, [elo]);

  useEffect(() => {
    requestRef.current = requestAnimationFrame(gameLoop);
    return () => cancelAnimationFrame(requestRef.current);
  }, [gameLoop]);

  // --- INPUT HANDLING ---
  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current || screen !== 'PLAYING') return;
    const rect = canvasRef.current.getBoundingClientRect();
    const scaleX = GAME_WIDTH / rect.width;
    const scaleY = GAME_HEIGHT / rect.height;
    
    pointerRef.current = {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
      active: true
    };
  };

  const handlePointerLeave = () => {
    pointerRef.current.active = false;
  };

  const currentRank = getRank(elo);

  return (
    <div className="relative w-screen h-screen overflow-hidden flex items-center justify-center font-sans" style={{ backgroundColor: SKINS[activeSkin].bg }} ref={containerRef}>
      {/* Removed scanline */}

      {/* GAME CANVAS */}
      <canvas
        ref={canvasRef}
        width={GAME_WIDTH}
        height={GAME_HEIGHT}
        className="max-w-full max-h-full object-contain border-4 border-white"
        style={{ aspectRatio: `${GAME_WIDTH}/${GAME_HEIGHT}` }}
        onPointerMove={handlePointerMove}
        onPointerDown={handlePointerMove}
        onPointerUp={handlePointerLeave}
        onPointerLeave={handlePointerLeave}
      />

      {/* UI OVERLAYS */}
      <AnimatePresence>
        {screen === 'MENU' && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 flex flex-col items-center justify-center z-20 bg-black/80"
          >
            <div className="glass-panel p-10 rounded-3xl flex flex-col items-center max-w-md w-full border-white/20 shadow-2xl">
              {menuScreen === 'MAIN' && (
                <>
                  <h1 className="text-7xl font-black mb-1 tracking-tighter text-center text-white border-b-4 border-white pb-2 w-full">FLUX</h1>
                  <h2 className="text-xl font-bold mb-8 tracking-[0.3em] text-white/90">GEOMETRY</h2>
                  
                  <div className="w-full mb-8">
                    <label className="block text-xs uppercase tracking-widest text-white mb-2 font-bold">Neural Link ID</label>
                    <input 
                      type="text" 
                      value={nickname}
                      onChange={(e) => setNickname(e.target.value)}
                      className="w-full bg-blue-950 border-4 border-white rounded-none px-4 py-3 text-white focus:outline-none transition-all font-mono font-bold"
                      placeholder="Enter ID..."
                    />
                  </div>

                  <div className="w-full grid grid-cols-2 gap-4">
                    <button onClick={resetGame} className="col-span-2 py-4 rounded-xl font-black uppercase tracking-widest text-lg glass-button border-green-500/50 text-green-400">Quick Match</button>
                    <button onClick={() => setMenuScreen('MATCHMAKING')} className="py-4 rounded-xl glass-button text-white font-black uppercase tracking-widest">Match</button>
                    <button onClick={() => setMenuScreen('SKINS')} className="py-4 rounded-xl glass-button text-white font-black uppercase tracking-widest">Skins</button>
                    <button onClick={() => setMenuScreen('GAME_SETTINGS')} className="col-span-2 py-4 rounded-xl glass-button text-white font-black uppercase tracking-widest">Settings</button>
                  </div>
                </>
              )}

              {menuScreen === 'SKINS' && (
                <>
                  <h2 className="text-3xl font-bold mb-8 text-white flex items-center gap-3"><span className="w-2 h-8 rounded-full" style={{ backgroundColor: SKINS[activeSkin].player }}></span>Select Skin</h2>
                  <div className="grid grid-cols-3 gap-4 mb-8">
                    {(Object.keys(SKINS) as SkinKey[]).map(key => (
                      <button 
                        key={key}
                        onClick={() => setActiveSkin(key)}
                        className={`w-20 h-20 rounded-2xl border-4 transition-all ${activeSkin === key ? 'scale-110 border-white shadow-[0_0_20px_white]' : 'border-transparent opacity-50 hover:opacity-100'}`}
                        style={{ backgroundColor: SKINS[key].player }}
                      />
                    ))}
                  </div>
                  <div className="w-full bg-black/40 p-4 rounded-2xl border border-white/10 mb-8 text-xs text-gray-400">
                    <p>Win Effect: <span className="text-white font-bold">{SKINS[activeSkin].winEffect}</span></p>
                    <p>Loss Effect: <span className="text-white font-bold">{SKINS[activeSkin].lossEffect}</span></p>
                    <p>Impact Sound: <span className="text-white font-bold">{SKINS[activeSkin].impactSound}</span></p>
                    <p>Paddle Model: <span className="text-white font-bold">{SKINS[activeSkin].paddleModel}</span></p>
                  </div>
                  <button onClick={() => setMenuScreen('MAIN')} className="w-full py-3 rounded-xl bg-white/10 text-white hover:bg-white/20">Back to Hub</button>
                </>
              )}

              {menuScreen === 'MATCHMAKING' && (
                <>
                  <h2 className="text-3xl font-bold mb-8 text-white flex items-center gap-3"><span className="w-2 h-8 rounded-full" style={{ backgroundColor: SKINS[activeSkin].player }}></span>Matchmaking</h2>
                  <div className="w-full bg-black/40 p-6 rounded-2xl border border-white/10 mb-8 shadow-inner">
                    <div className="flex justify-between items-center mb-4">
                      <span className="text-sm text-gray-400 uppercase tracking-wider">Your ELO</span>
                      <span className="text-4xl font-mono font-bold text-white" style={{ textShadow: `0 0 10px ${SKINS[activeSkin].player}` }}>{elo}</span>
                    </div>
                    <div className="text-center text-xs text-gray-500 bg-white/5 py-2 rounded-lg">Opponents matched within ±100 ELO</div>
                  </div>
                  <button onClick={() => setMenuScreen('MAIN')} className="w-full py-3 rounded-xl bg-white/10 text-white hover:bg-white/20">Back to Hub</button>
                </>
              )}

              {menuScreen === 'GAME_SETTINGS' && (
                <>
                  <h2 className="text-3xl font-bold mb-8 text-white flex items-center gap-3"><span className="w-2 h-8 rounded-full" style={{ backgroundColor: SKINS[activeSkin].player }}></span>Game Settings</h2>
                  <div className="w-full flex flex-col gap-6 mb-8">
                    <div className="flex flex-col gap-3">
                      <label className="text-xs text-gray-400 uppercase tracking-wider">AI Difficulty</label>
                      <div className="grid grid-cols-2 gap-2">
                        {(['EASY', 'MEDIUM', 'HARD', 'IMPOSSIBLE'] as const).map(diff => (
                          <button key={diff} onClick={() => setAiDifficulty(diff)} className={`py-3 rounded-lg text-xs font-bold transition-all ${aiDifficulty === diff ? 'bg-white text-black shadow-[0_0_15px_white]' : 'bg-white/5 text-white hover:bg-white/10'}`}>{diff}</button>
                        ))}
                      </div>
                    </div>
                    <div className="flex flex-col gap-3">
                      <label className="text-xs text-gray-400 uppercase tracking-wider">Paddle Size: <span className="text-white font-mono">{paddleSize}</span></label>
                      <input type="range" min="30" max="80" value={paddleSize} onChange={(e) => setPaddleSize(Number(e.target.value))} className="w-full accent-white" />
                    </div>
                  </div>
                  <button onClick={() => setMenuScreen('MAIN')} className="w-full py-3 rounded-xl bg-white/10 text-white hover:bg-white/20">Back to Hub</button>
                </>
              )}

            </div>
          </motion.div>
        )}

        {screen === 'RESULTS' && (
          <motion.div 
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            className="absolute inset-0 flex flex-col items-center justify-center z-20 bg-black/80"
          >
            <div className="glass-panel p-12 rounded-3xl flex flex-col items-center max-w-md w-full" style={{ borderColor: winner === 'PLAYER' ? SKINS[activeSkin].player : SKINS[activeSkin].enemy }}>
              <Trophy className="w-20 h-20 mb-6" style={{ color: winner === 'PLAYER' ? SKINS[activeSkin].player : SKINS[activeSkin].enemy }} />
              <h2 className="text-4xl font-black mb-2 uppercase tracking-widest" style={{ color: winner === 'PLAYER' ? SKINS[activeSkin].player : SKINS[activeSkin].enemy, textShadow: `0 0 20px ${winner === 'PLAYER' ? SKINS[activeSkin].player : SKINS[activeSkin].enemy}` }}>
                {winner === 'PLAYER' ? 'Victory' : 'Defeat'}
              </h2>
              
              <div className="my-8 text-center w-full bg-black/40 p-6 rounded-2xl border border-white/5">
                <p className="text-sm text-gray-400 uppercase tracking-widest mb-4">ELO Rating</p>
                <div className="flex items-center justify-center gap-4">
                  <span className="text-5xl font-mono font-bold text-white">{displayElo}</span>
                  <motion.span 
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.5 }}
                    className={`text-2xl font-bold ${eloChange >= 0 ? 'text-green-400' : 'text-red-400'}`}
                  >
                    {eloChange >= 0 ? '+' : ''}{eloChange}
                  </motion.span>
                </div>
                <div className="mt-4 pt-4 border-t border-white/10">
                  <span className="text-sm font-bold tracking-widest uppercase" style={{ color: getRank(displayElo).color }}>{getRank(displayElo).name}</span>
                </div>
              </div>

              <button 
                onClick={() => setScreen('MENU')}
                className="glass-button w-full py-4 rounded-xl flex items-center justify-center gap-3 text-lg font-bold tracking-wider uppercase text-white"
              >
                Return to Hub
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* OVERDRIVE CHEAT ENGINE HUD */}
      {isCheatUnlocked && (
        <>
          <motion.div 
            drag
            dragMomentum={false}
            className="absolute top-10 left-10 z-50 cursor-move"
          >
            <button 
              onClick={() => setShowCheatMenu(!showCheatMenu)}
              className={`w-14 h-14 rounded-full glass-panel flex items-center justify-center border-2 ${showCheatMenu ? 'border-red-500 shadow-[0_0_15px_rgba(255,0,0,0.5)]' : 'border-white/20 hover:border-white/50'} transition-all`}
            >
              <Power className={`w-6 h-6 ${showCheatMenu ? 'text-red-500' : 'text-white'}`} />
            </button>
          </motion.div>

          <AnimatePresence>
            {showCheatMenu && (
              <motion.div 
                initial={{ opacity: 0, x: -50 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -50 }}
                className="absolute top-28 left-10 z-40 glass-panel p-6 rounded-2xl w-80 border-red-500/30 shadow-[0_0_30px_rgba(255,0,0,0.15)] bg-black"
              >
                <div className="flex items-center gap-3 mb-6 border-b border-white/10 pb-4">
                  <Shield className="w-6 h-6 text-red-500" />
                  <h3 className="text-xl font-black tracking-widest text-red-400 uppercase">Overdrive</h3>
                </div>

                <div className="flex gap-2 mb-4 overflow-x-auto pb-2 custom-scrollbar">
                  {(['COMBAT', 'GAMEPLAY', 'VISUALS', 'PHYSICS', 'UTILITY'] as const).map(tab => (
                    <button 
                      key={tab}
                      onClick={() => setActiveTab(tab)}
                      className={`px-3 py-1 text-xs font-bold rounded-full transition-all whitespace-nowrap ${activeTab === tab ? 'bg-red-500 text-white' : 'bg-white/10 text-gray-400 hover:bg-white/20'}`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>

                <div className="space-y-3 max-h-[50vh] overflow-y-auto pr-2 custom-scrollbar">
                  {activeTab === 'COMBAT' && (
                    <>
                      <CheatToggle icon={<Target />} label="Aimbot Assist" active={cheatConfig.aimbot} onClick={() => setCheatConfig(p => ({...p, aimbot: !p.aimbot}))} />
                      <CheatToggle icon={<Settings />} label="Curveball Spin" active={cheatConfig.curveball} onClick={() => setCheatConfig(p => ({...p, curveball: !p.curveball}))} />
                      <CheatToggle icon={<Zap />} label="Quantum Magnet" active={cheatConfig.quantumMagnet} onClick={() => setCheatConfig(p => ({...p, quantumMagnet: !p.quantumMagnet}))} />
                      <CheatToggle icon={<Maximize />} label="Giant Puck" active={cheatConfig.giantPuck} onClick={() => setCheatConfig(p => ({...p, giantPuck: !p.giantPuck}))} />
                      <CheatToggle icon={<Shield />} label="Perfect Defense" active={cheatConfig.perfectDefense} onClick={() => setCheatConfig(p => ({...p, perfectDefense: !p.perfectDefense}))} />
                      <CheatToggle icon={<Target />} label="Goal Assist" active={cheatConfig.goalAssist} onClick={() => setCheatConfig(p => ({...p, goalAssist: !p.goalAssist}))} />
                      <CheatToggle icon={<Power />} label="Freeze Enemy" active={cheatConfig.freezeEnemy} onClick={() => setCheatConfig(p => ({...p, freezeEnemy: !p.freezeEnemy}))} />
                    </>
                  )}

                  {activeTab === 'GAMEPLAY' && (
                    <>
                      <CheatToggle icon={<Cpu />} label="AI Autoplay" active={cheatConfig.autoPlay} onClick={() => setCheatConfig(p => ({...p, autoPlay: !p.autoPlay}))} />
                      <CheatToggle icon={<Target />} label="Instant Goal" active={cheatConfig.instantGoal} onClick={() => setCheatConfig(p => ({...p, instantGoal: !p.instantGoal}))} />
                      <CheatToggle icon={<Zap />} label="No Friction" active={cheatConfig.noFriction} onClick={() => setCheatConfig(p => ({...p, noFriction: !p.noFriction}))} />
                      <CheatToggle icon={<Trophy />} label="Infinite Score" active={cheatConfig.infiniteScore} onClick={() => setCheatConfig(p => ({...p, infiniteScore: !p.infiniteScore}))} />
                    </>
                  )}

                  {activeTab === 'VISUALS' && (
                    <>
                      <CheatToggle icon={<EyeOff />} label="Prediction Viz" active={cheatConfig.predictionViz} onClick={() => setCheatConfig(p => ({...p, predictionViz: !p.predictionViz}))} />
                      <CheatToggle icon={<Crosshair />} label="ESP Predict" active={cheatConfig.espPredict} onClick={() => setCheatConfig(p => ({...p, espPredict: !p.espPredict}))} />
                      <CheatToggle icon={<Activity />} label="Vector ESP" active={cheatConfig.vectorEsp} onClick={() => setCheatConfig(p => ({...p, vectorEsp: !p.vectorEsp}))} />
                      <CheatToggle icon={<EyeOff />} label="Invisibility" active={cheatConfig.invisibility} onClick={() => setCheatConfig(p => ({...p, invisibility: !p.invisibility}))} />
                      <CheatToggle icon={<Target />} label="Hitbox Viz" active={cheatConfig.hitboxViz} onClick={() => setCheatConfig(p => ({...p, hitboxViz: !p.hitboxViz}))} />
                    </>
                  )}

                  {activeTab === 'PHYSICS' && (
                    <>
                      <div className="pt-2">
                        <label className="flex justify-between text-xs text-gray-400 uppercase tracking-wider mb-2">
                          <span>Puck Speed</span>
                          <span className="text-red-400 font-mono">{cheatConfig.puckSpeedMult.toFixed(1)}x</span>
                        </label>
                        <input type="range" min="0.5" max="3" step="0.1" value={cheatConfig.puckSpeedMult} onChange={(e) => setCheatConfig(p => ({...p, puckSpeedMult: parseFloat(e.target.value)}))} className="w-full accent-red-500" />
                      </div>
                      <div className="pt-2">
                        <label className="flex justify-between text-xs text-gray-400 uppercase tracking-wider mb-2">
                          <span>Paddle Size</span>
                          <span className="text-red-400 font-mono">{cheatConfig.paddleSizeMult.toFixed(1)}x</span>
                        </label>
                        <input type="range" min="0.5" max="2" step="0.1" value={cheatConfig.paddleSizeMult} onChange={(e) => setCheatConfig(p => ({...p, paddleSizeMult: parseFloat(e.target.value)}))} className="w-full accent-red-500" />
                      </div>
                      <div className="pt-2">
                        <label className="flex justify-between text-xs text-gray-400 uppercase tracking-wider mb-2">
                          <span>Gravity</span>
                          <span className="text-red-400 font-mono">{cheatConfig.gravity.toFixed(1)}x</span>
                        </label>
                        <input type="range" min="0" max="2" step="0.1" value={cheatConfig.gravity} onChange={(e) => setCheatConfig(p => ({...p, gravity: parseFloat(e.target.value)}))} className="w-full accent-red-500" />
                      </div>
                    </>
                  )}

                  {activeTab === 'UTILITY' && (
                    <>
                      <CheatToggle icon={<Shield />} label="Hitbox Manipulator" active={cheatConfig.hitboxManipulator} onClick={() => setCheatConfig(p => ({...p, hitboxManipulator: !p.hitboxManipulator}))} />
                      <CheatToggle icon={<FastForward />} label="Auto-Farm Mode" active={cheatConfig.autoFarm} onClick={() => setCheatConfig(p => ({...p, autoFarm: !p.autoFarm}))} />
                      <div className="pt-4 border-t border-white/10 mt-4">
                        <label className="flex justify-between text-xs text-gray-400 uppercase tracking-wider mb-2">
                          <span>Time Warp</span>
                          <span className="text-red-400 font-mono">{cheatConfig.timeWarp.toFixed(1)}x</span>
                        </label>
                        <input type="range" min="0.1" max="3" step="0.1" value={cheatConfig.timeWarp} onChange={(e) => setCheatConfig(p => ({...p, timeWarp: parseFloat(e.target.value)}))} className="w-full accent-red-500" />
                      </div>
                    </>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}
    </div>
  );
}

function CheatSection({ title, icon, children }: { title: string, icon: React.ReactNode, children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div className="border border-white/5 rounded-xl bg-white/5 overflow-hidden">
      <div 
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center justify-between p-3 cursor-pointer hover:bg-white/10 transition-colors"
      >
        <div className="flex items-center gap-3 text-gray-300">
          {icon}
          <span className="text-sm font-bold uppercase tracking-wider">{title}</span>
        </div>
        <div className="text-gray-500">{isOpen ? '▼' : '▶'}</div>
      </div>
      {isOpen && <div className="p-3 pt-0 space-y-2">{children}</div>}
    </div>
  );
}

function CheatToggle({ icon, label, active, onClick }: { icon: React.ReactNode, label: string, active: boolean, onClick: () => void }) {
  return (
    <div 
      onClick={onClick}
      className={`flex items-center justify-between p-3 rounded-xl cursor-pointer transition-all border ${active ? 'bg-red-500/10 border-red-500/50' : 'bg-white/5 border-transparent hover:bg-white/10'}`}
    >
      <div className="flex items-center gap-3">
        <div className={`${active ? 'text-red-400' : 'text-gray-500'} w-5 h-5`}>
          {icon}
        </div>
        <span className={`text-sm font-medium ${active ? 'text-white' : 'text-gray-400'}`}>{label}</span>
      </div>
      <div className={`w-10 h-5 rounded-full relative transition-colors ${active ? 'bg-red-500' : 'bg-gray-700'}`}>
        <div className={`absolute top-1 w-3 h-3 rounded-full bg-white transition-all ${active ? 'left-6' : 'left-1'}`} />
      </div>
    </div>
  );
}
