"use strict";

const gifts = {
  bloom: {
    name: "Bloomcraft",
    preview: "Plants",
    icon: "🌺",
    colour: "#f6a2bb",
    power: "You can grow any plant with a wiggle of your fingers.",
    reason: "You see what little things could become. A single seed in your hands might turn into a treehouse by lunchtime!",
    prompt: "Pretend to plant a seed in your hand. Act out how it grows. Can someone guess what you planted?"
  },
  critter: {
    name: "Critter Talk",
    preview: "Animals",
    icon: "🐾",
    colour: "#8cdcc4",
    power: "You can chat with any animal, even a beetle!",
    reason: "You get curious about little creatures. A fox might tell you a secret, or a pigeon might invite you to a rooftop party.",
    prompt: "Make up a message in animal sounds. Ask someone to guess what you said, or make up the animal’s reply."
  },
  glow: {
    name: "Glowweaving",
    preview: "Light",
    icon: "☀️",
    colour: "#ffcf79",
    power: "You can twist light into shapes with your hands.",
    reason: "You find bright ideas in ordinary places. You might hang a glowing moon over a blanket fort or draw a map with starlight.",
    prompt: "Draw a glowing shape in the air with your finger. Can someone guess what it is?"
  },
  cloud: {
    name: "Cloud Calling",
    preview: "Weather",
    icon: "🌈",
    colour: "#9abcf6",
    power: "You can call a tiny cloud and choose what kind of weather it makes.",
    reason: "You make an adventure out of whatever the sky brings. Your cloud can cool down a hot picnic or make one small rainbow.",
    prompt: "Make a weather forecast for the room. Use a sound and a move to show what’s coming!"
  },
  doodle: {
    name: "Doodle Doors",
    preview: "Drawing",
    icon: "🎨",
    colour: "#d7a9fc",
    power: "You can step right into any place you draw.",
    reason: "You dream up worlds from almost anything. Draw a library under the sea and you could be there for story time!",
    prompt: "Draw an imaginary door in the air. Step through it and act out what you find on the other side."
  },
  echo: {
    name: "Echo Magic",
    preview: "Music",
    icon: "🎵",
    colour: "#ffae86",
    power: "You can make a beat that sets nearby things dancing.",
    reason: "You find a rhythm anywhere. With a few taps, the spoons might do a conga line and the cushions might join in.",
    prompt: "Tap a short beat and pick something in the room. Show how it would dance to your music!"
  }
};

const questions = [
  {
    title: "What sounds fun on a free afternoon?",
    options: [
      { icon: "🪴", text: "Grow something in a pot.", gift: "bloom" },
      { icon: "🐞", text: "Look for little creatures.", gift: "critter" },
      { icon: "✏️", text: "Draw a made-up world.", gift: "doodle" }
    ]
  },
  {
    title: "What would you bring to a family party?",
    options: [
      { icon: "🎵", text: "A song everyone can dance to.", gift: "echo" },
      { icon: "✨", text: "A string of twinkly lights.", gift: "glow" },
      { icon: "🪁", text: "A kite to fly outside.", gift: "cloud" }
    ]
  },
  {
    title: "You find an empty box. What does it become?",
    options: [
      { icon: "🏰", text: "A tiny castle.", gift: "doodle" },
      { icon: "🌱", text: "A home for a baby plant.", gift: "bloom" },
      { icon: "🥁", text: "A drum for a band.", gift: "echo" }
    ]
  },
  {
    title: "It starts to rain. What would you do?",
    options: [
      { icon: "💧", text: "Splash in the biggest puddle.", gift: "cloud" },
      { icon: "🔦", text: "Build a fort with flashlights.", gift: "glow" },
      { icon: "🐌", text: "See what creatures come out.", gift: "critter" }
    ]
  },
  {
    title: "Someone you love needs a smile. What would you do?",
    options: [
      { icon: "🎭", text: "Put on a shadow puppet show.", gift: "glow" },
      { icon: "🎤", text: "Make up a silly song.", gift: "echo" },
      { icon: "💬", text: "Draw them a funny comic.", gift: "doodle" }
    ]
  },
  {
    title: "Which secret spot would you explore?",
    options: [
      { icon: "🐿️", text: "A hideout full of tiny animals.", gift: "critter" },
      { icon: "🌼", text: "A garden full of giant flowers.", gift: "bloom" },
      { icon: "☁️", text: "A bridge that floats in the clouds.", gift: "cloud" }
    ]
  },
  {
    title: "How would you help with a treasure hunt?",
    options: [
      { icon: "🌷", text: "Hide treasure in a flower bed.", gift: "bloom" },
      { icon: "🐕", text: "Ask a dog to help sniff it out.", gift: "critter" },
      { icon: "🏮", text: "Make a trail of glowing clues.", gift: "glow" }
    ]
  },
  {
    title: "What would you add to a magical parade?",
    options: [
      { icon: "🐉", text: "Paper dragons that come to life.", gift: "doodle" },
      { icon: "👏", text: "A giant beat everyone can clap to.", gift: "echo" },
      { icon: "🌈", text: "A rainbow that follows the floats.", gift: "cloud" }
    ]
  }
];

function get(id) {
  return document.getElementById(id);
}

const setupForm = get("setup-form");
const questionForm = get("question-form");
const answerOptions = get("answer-options");
const progress = get("progress");
const nextQuestion = get("next-question");
const helpDialog = get("help-dialog");
const leaveDialog = get("leave-dialog");
const revealScreen = get("reveal");
const doorScene = get("door-scene");
const doorIntro = get("door-intro");
const openDoor = get("open-door");
const result = get("result");

let screen = get("welcome");
let playerCount = 1;
let questionIndex = 0;
let answers = [];
let results = [];

function show(id) {
  screen.hidden = true;
  screen = get(id);
  screen.hidden = false;
  screen.querySelector("h1").focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function makeGiftDoor(gift) {
  const door = document.createElement("span");
  door.className = "gift-door";
  door.setAttribute("aria-hidden", "true");
  door.style.setProperty("--gift", gift.colour);
  door.textContent = gift.icon;
  return door;
}

for (const gift of Object.values(gifts)) {
  const tile = document.createElement("li");
  tile.className = "gift-tile";
  tile.append(makeGiftDoor(gift), gift.preview);
  get("gift-list").append(tile);
}

const progressSteps = questions.map(() => document.createElement("span"));
progress.replaceChildren(...progressSteps);
progress.setAttribute("aria-valuemax", questions.length);

function renderQuestion() {
  const question = questions[questionIndex];
  get("question-title").textContent = question.title;
  get("question-count").textContent = `Question ${questionIndex + 1} of ${questions.length}`;
  const player = get("player-count");
  player.hidden = playerCount === 1;
  player.textContent = `Player ${results.length + 1} of ${playerCount}`;

  progress.setAttribute("aria-valuenow", questionIndex);
  progressSteps.forEach((step, index) => step.classList.toggle("filled", index < questionIndex));

  const choices = question.options.map(option => {
    const label = document.createElement("label");
    label.className = "choice";

    const input = document.createElement("input");
    input.type = "radio";
    input.name = "answer";
    input.value = option.gift;
    input.checked = answers[questionIndex] === option.gift;

    const content = document.createElement("span");
    const icon = document.createElement("span");
    icon.className = "answer-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = option.icon;

    content.append(icon, option.text);
    label.append(input, content);
    return label;
  });
  answerOptions.replaceChildren(...choices);

  get("previous-question").hidden = questionIndex === 0;
  nextQuestion.disabled = !answers[questionIndex];
  nextQuestion.textContent = questionIndex === questions.length - 1 ? "Find my door" : "Next question";
  show("quiz");
}

function beginTurn() {
  questionIndex = 0;
  answers = [];
  renderQuestion();
}

function startGame(count) {
  playerCount = count;
  results = [];
  beginTurn();
}

function chooseGift(picks) {
  const totals = new Map();
  for (const pick of picks) {
    totals.set(pick, (totals.get(pick) ?? 0) + 1);
  }

  const topScore = Math.max(...totals.values());
  // The latest answer among tied gifts settles the tie.
  return [...picks].reverse().find(pick => totals.get(pick) === topScore);
}

function showDoor() {
  doorScene.classList.remove("is-open");
  doorIntro.hidden = false;
  openDoor.disabled = false;
  result.hidden = true;
  revealScreen.setAttribute("aria-labelledby", "reveal-title");
  show("reveal");
}

async function revealGift() {
  const gift = gifts[chooseGift(answers)];
  openDoor.disabled = true;
  doorScene.style.setProperty("--gift", gift.colour);
  get("result-icon").textContent = gift.icon;
  doorScene.classList.add("is-open");

  const leaf = doorScene.querySelector(".door-leaf-left");
  await Promise.allSettled(leaf.getAnimations().map(animation => animation.finished));
  if (screen !== revealScreen) return;

  results.push(gift);

  get("result-label").textContent = playerCount === 1 ? "Your magical gift" : `Player ${results.length}’s magical gift`;
  get("result-title").textContent = gift.name;
  get("result-power").textContent = gift.power;
  get("result-reason").textContent = gift.reason;
  get("result-prompt-title").textContent = playerCount === 1 ? "Try your gift" : "Try it together";
  get("result-prompt").textContent = gift.prompt;
  const next = get("result-next");
  if (playerCount === 1) {
    next.textContent = "Play again";
  } else {
    next.textContent = results.length < playerCount ? "Next player" : "See everyone’s gifts";
  }
  doorIntro.hidden = true;
  result.hidden = false;
  revealScreen.setAttribute("aria-labelledby", "result-title");
  get("result-title").focus({ preventScroll: true });
}

function showGroup() {
  const cards = results.map((gift, index) => {
    const card = document.createElement("li");
    card.className = "group-card";
    const details = document.createElement("div");
    const player = document.createElement("p");
    player.textContent = `Player ${index + 1}`;
    const name = document.createElement("h2");
    name.textContent = gift.name;
    details.append(player, name);
    card.append(makeGiftDoor(gift), details);
    return card;
  });
  get("group-results").replaceChildren(...cards);
  show("group");
}

get("play-solo").addEventListener("click", () => startGame(1));
get("play-together").addEventListener("click", () => show("setup"));
get("help-button").addEventListener("click", () => helpDialog.showModal());

get("home-button").addEventListener("click", () => {
  const unfinishedReveal = screen === revealScreen && (result.hidden || results.length < playerCount);
  if (["quiz", "handoff"].includes(screen.id) || unfinishedReveal) {
    leaveDialog.returnValue = "stay";
    leaveDialog.showModal();
    return;
  }
  show("welcome");
});

leaveDialog.addEventListener("close", () => {
  if (leaveDialog.returnValue === "leave") show("welcome");
});

setupForm.addEventListener("submit", event => {
  event.preventDefault();
  startGame(Number(new FormData(setupForm).get("players")));
});

answerOptions.addEventListener("change", event => {
  answers[questionIndex] = event.target.value;
  nextQuestion.disabled = false;
});

get("previous-question").addEventListener("click", () => {
  questionIndex -= 1;
  renderQuestion();
});

questionForm.addEventListener("submit", event => {
  event.preventDefault();
  if (!answers[questionIndex]) return;

  if (questionIndex === questions.length - 1) {
    showDoor();
  } else {
    questionIndex += 1;
    renderQuestion();
  }
});

openDoor.addEventListener("click", revealGift);
get("begin-turn").addEventListener("click", beginTurn);
get("play-again").addEventListener("click", () => show("setup"));

get("result-next").addEventListener("click", () => {
  if (playerCount === 1) {
    startGame(1);
  } else if (results.length < playerCount) {
    get("handoff-title").textContent = `Player ${results.length + 1}, you’re up!`;
    show("handoff");
  } else {
    showGroup();
  }
});
