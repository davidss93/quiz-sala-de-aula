// host.js — lógica do painel do professor
const socket = io();

const screens = {
  create: document.getElementById('screen-create'),
  lobby: document.getElementById('screen-lobby'),
  question: document.getElementById('screen-question'),
  results: document.getElementById('screen-results'),
  podium: document.getElementById('screen-podium'),
};

function showScreen(name) {
  Object.values(screens).forEach((el) => el.classList.add('hidden'));
  screens[name].classList.remove('hidden');
}

let countdownInterval = null;
let maxPlayers = 50;

// ---------- Criar sala ----------
document.getElementById('btn-create').addEventListener('click', () => {
  socket.emit('host:create-room', {}, (res) => {
    if (!res.ok) return;
    maxPlayers = res.maxPlayers;
    document.getElementById('lobby-pin').textContent = res.pin;
    showScreen('lobby');
  });
});

// ---------- Lobby: jogadores entrando/saindo ----------
function renderLobbyPlayers(players) {
  const grid = document.getElementById('lobby-players');
  grid.innerHTML = players.map((p) => `<span class="player-chip">${escapeHTML(p.name)}</span>`).join('');
  document.getElementById('lobby-count').textContent = players.length;
  const btnStart = document.getElementById('btn-start');
  btnStart.disabled = players.length === 0;
  document.getElementById('lobby-hint').textContent =
    players.length === 0
      ? 'Aguardando pelo menos 1 jogador…'
      : players.length >= maxPlayers
      ? 'Sala cheia!'
      : `${players.length} de ${maxPlayers} jogadores prontos.`;
}

socket.on('host:player-joined', ({ players }) => renderLobbyPlayers(players));
socket.on('host:player-left', ({ players }) => renderLobbyPlayers(players));

function escapeHTML(str) {
  return str.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- Iniciar / avançar / encerrar ----------
document.getElementById('btn-start').addEventListener('click', () => {
  socket.emit('host:start-game');
});

document.getElementById('btn-next').addEventListener('click', () => {
  socket.emit('host:next-question');
});

document.getElementById('btn-restart').addEventListener('click', () => {
  window.location.reload();
});

// ---------- Tela de pergunta ----------
socket.on('host:question-started', ({ questionNumber, total, question, options, optionStyles, timeLimit }) => {
  document.getElementById('q-progress').textContent = `Pergunta ${questionNumber} de ${total}`;
  document.getElementById('q-text').textContent = question;
  document.getElementById('q-answered-count').textContent = '0 respostas';

  const grid = document.getElementById('q-options');
  grid.innerHTML = options
    .map(
      (opt, i) => `
      <div class="option-tile" data-opt="${i}">
        ${shapeSVG(optionStyles[i].shape, 28)}
        <span>${escapeHTML(opt)}</span>
      </div>`
    )
    .join('');

  startCountdown(timeLimit);
  showScreen('question');
});

socket.on('host:answer-received', ({ totalAnswered, totalPlayers }) => {
  document.getElementById('q-answered-count').textContent = `${totalAnswered} de ${totalPlayers} respostas`;
});

function startCountdown(seconds) {
  const el = document.getElementById('q-timer');
  let remaining = seconds;
  el.textContent = remaining;
  el.classList.remove('low');
  clearInterval(countdownInterval);
  countdownInterval = setInterval(() => {
    remaining -= 1;
    el.textContent = Math.max(remaining, 0);
    if (remaining <= 5) el.classList.add('low');
    if (remaining <= 0) clearInterval(countdownInterval);
  }, 1000);
}

// ---------- Resultados da pergunta ----------
socket.on('host:question-ended', ({ counts, optionStyles, correctIndex, correctText, leaderboard, isLastQuestion }) => {
  clearInterval(countdownInterval);

  // Marca a alternativa correta na tela da pergunta antes de trocar (breve destaque)
  document.querySelectorAll('.option-tile').forEach((tile) => {
    const idx = Number(tile.dataset.opt);
    tile.classList.toggle('correct', idx === correctIndex);
    tile.classList.toggle('dim', idx !== correctIndex);
  });

  document.getElementById('results-correct-label').textContent = `Resposta certa: ${correctText}`;

  const maxCount = Math.max(1, ...counts);
  const bars = document.getElementById('results-bars');
  bars.innerHTML = counts
    .map((count, i) => {
      const heightPct = Math.round((count / maxCount) * 100);
      return `
        <div class="result-bar-col">
          <div class="result-bar" data-opt="${i}" style="height:${Math.max(heightPct, 4)}%;">${count}</div>
          ${shapeSVG(optionStyles[i].shape, 22)}
        </div>`;
    })
    .join('');

  const list = document.getElementById('results-leaderboard');
  list.innerHTML = leaderboard
    .map((p, i) => `
      <li class="leaderboard-row">
        <span><span class="rank">${i + 1}º</span>${escapeHTML(p.name)}</span>
        <span>${p.score} pts</span>
      </li>`)
    .join('') || '<li class="muted">Ninguém pontuou ainda.</li>';

  document.getElementById('btn-next').textContent = isLastQuestion ? 'Ver pódio final' : 'Próxima pergunta';

  showScreen('results');
});

// ---------- Pódio final ----------
socket.on('host:game-ended', ({ podium }) => {
  const order = ['second', 'first', 'third']; // ordem visual: 2º, 1º, 3º
  const byRank = [podium[1], podium[0], podium[2]];
  const el = document.getElementById('podium');
  el.innerHTML = order
    .map((cls, i) => {
      const p = byRank[i];
      if (!p) return `<div class="podium-col ${cls}"><div class="podium-block">-</div></div>`;
      return `
        <div class="podium-col ${cls}">
          <span>${escapeHTML(p.name)}</span>
          <div class="podium-block">${p.score}</div>
        </div>`;
    })
    .join('');
  showScreen('podium');
});
