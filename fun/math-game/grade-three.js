(function () {
  "use strict";

  const categories = {
    number: ["Number", "🧮"],
    spatial: ["Shapes & measurement", "📐"],
    algebra: ["Patterns & equations", "🧩"],
    data: ["Graphs & chance", "📊"]
  };

  function shuffle(items, random) {
    const result = items.slice();
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function options(answer, alternatives) {
    return [...new Set([answer, ...alternatives])].slice(0, 4).map(String);
  }

  function question(text, hint, explanation, answer, extra = {}) {
    return { text, hint, explanation, answer: [String(answer)], type: "single", ...extra };
  }

  const skills = {
    placeValue: ["number", "Place value & rounding", (int, stretch) => {
      const place = stretch ? 100 : 10;
      const base = place * int(1, stretch ? 8 : 88);
      const number = base + int(1, place - 1);
      const answer = Math.round(number / place) * place;
      return question(
        `The owl library has ${number} books. About how many is that, rounded to the nearest ${place === 10 ? "ten" : "hundred"}?`,
        `Find the two nearest multiples of ${place}. Which one is closer? Halfway rounds up.`,
        `${number} is ${number - base} away from ${base} and ${base + place - number} away from ${base + place}. It rounds to ${answer}.`,
        answer, { options: options(answer, [base, base + place, base + 2 * place, number]), type: "select" }
      );
    }],

    compare: ["number", "Ordering numbers", (int, stretch) => {
      const base = 100 * int(1, 7);
      const numbers = stretch ? [base + 27, base + 72, base + 7, base + 70] :
        [base + 36, base + 63, base + 21, base + 16];
      const answer = numbers.slice().sort((a, b) => a - b).map(String);
      return question(
        "Four teams collected leaves. Put their totals in order from smallest to largest.",
        "Start with the hundreds digit. When the hundreds match, look at the tens, then the ones.",
        `From smallest to largest, the counts are ${answer.join(", ")}.`, null,
        { type: "order", options: numbers.map(String), answer }
      );
    }],

    operations: ["number", "Choosing operations", (int, stretch) => {
      const boxes = int(3, stretch ? 8 : 5);
      const each = stretch ? 5 : 2;
      const gone = int(1, boxes);
      const answer = boxes * each - gone;
      return question(
        `Pip packs ${boxes} boxes with ${each} muffins in each box, then gives away ${gone} muffins. Which expression tells how many muffins are left?`,
        "First find the total in all the equal groups. Giving muffins away is a second step.",
        `${boxes} groups of ${each} make ${boxes * each}. Take away ${gone} to get ${answer} muffins.`,
        `${boxes} × ${each} − ${gone}`, {
          options: [`${boxes} × ${each} − ${gone}`, `${boxes} + ${each} − ${gone}`,
            `${boxes} × ${each} + ${gone}`, `${boxes} + ${each} + ${gone}`]
        }
      );
    }],

    addSubtract: ["number", "Addition & subtraction", (int, stretch) => {
      const first = int(12, stretch ? 320 : 48);
      const found = int(12, stretch ? 220 : 35);
      const gave = int(5, first - 1);
      const total = first + found;
      return question(
        `Luna has ${first} beads. She finds ${found} more and gives ${gave} away. How many beads does she have now?`,
        `Find how many beads Luna has after she finds more. Then think about what happens when she gives some away.`,
        `${first} + ${found} = ${total}. Then ${total} − ${gave} = ${total - gave} beads.`,
        total - gave, { type: "number", unit: "beads" }
      );
    }],

    arrays: ["number", "Arrays & related facts", (int, stretch) => {
      const rows = int(3, stretch ? 10 : 5);
      const columns = stretch ? 10 : 5;
      const total = rows * columns;
      return question(
        `Pip's garden has ${rows} equal rows with ${columns} sprouts in each. Pick both equations that match the garden.`,
        "Use multiplication to find how many there are altogether. Use division to split the total into equal rows.",
        `${rows} rows of ${columns} make ${total}. Sharing ${total} sprouts among ${rows} rows puts ${columns} in each row.`, null,
        { type: "multiple", answer: [`${rows} × ${columns} = ${total}`, `${total} ÷ ${rows} = ${columns}`],
          options: [`${rows} × ${columns} = ${total}`, `${total} ÷ ${rows} = ${columns}`,
            `${rows} + ${columns} = ${total}`, `${total} − ${rows} = ${columns}`],
          visual: { type: "tiles", rows, columns, symbol: "🌱", label: `${rows} rows with ${columns} sprouts per row` } }
      );
    }],

    fractions: ["number", "Fair shares & fractions", (int, stretch) => {
      const friends = stretch ? 4 : 2;
      const whole = int(1, 3);
      const pizzas = whole * friends + 1;
      const answer = `${whole} and 1/${friends}`;
      return question(
        `There are ${pizzas} small pizzas for ${friends} friends. Everyone gets the same amount. How much pizza does each friend get?`,
        "Give each friend the same number of whole pizzas first. Then cut the leftover pizza into equal pieces.",
        `Each friend gets ${whole} whole ${whole === 1 ? "pizza" : "pizzas"}. Split the last pizza into ${friends} equal pieces and give one to each friend. Each gets ${answer} pizzas.`,
        answer, { options: [answer, `1/${friends}`, String(whole), `${whole + 1} and 1/${friends}`] }
      );
    }],

    equivalentFractions: ["number", "Equivalent fractions", (int, stretch) => {
      const parts = stretch ? (int(0, 1) ? 6 : 8) : 4;
      const half = parts / 2;
      return question(
        `Luna paints half of a banner. The banner is divided into ${parts} equal sections. Which fraction of the banner is painted?`,
        "Equal pieces cover the same amount. Count how many pieces are shaded and how many pieces there are altogether.",
        `${half} of the ${parts} equal sections are shaded. That is ${half}/${parts}, or one half.`,
        `${half}/${parts}`, { options: [`${half}/${parts}`, `1/${parts}`, `${half + 1}/${parts}`, `${parts}/${parts}`],
          visual: { type: "fraction", parts, half } }
      );
    }],

    money: ["number", "Canadian money & change", (int, stretch) => {
      if (stretch && int(0, 1)) {
        const paid = int(2, 4) * 5;
        const price = int(4, paid - 2);
        return question(
          `An owl notebook costs $${price}. Pip pays with $${paid} in Canadian bills. How much change should Pip get?`,
          `Count up from $${price} to $${paid}, or subtract the price from the amount paid.`,
          `$${paid} − $${price} = $${paid - price} in change.`,
          paid - price, { type: "number", unit: "dollars" }
        );
      }
      const cost = (stretch ? int(5, 17) : int(2, 8)) * 5;
      const paid = stretch ? 95 : 50;
      const change = paid - cost;
      return question(
        `A pencil at the owl shop costs ${cost}¢. Pip pays ${paid}¢. How much change should Pip get?`,
        `Try counting up from ${cost}¢ to ${paid}¢ in steps of 5¢. Each step is one nickel.`,
        `${paid}¢ − ${cost}¢ = ${change}¢. That's ${change / 5} nickels.`,
        change, { type: "number", unit: "cents" }
      );
    }],

    solids: ["spatial", "3-D shapes", (int, stretch) => {
      const shape = (stretch ? ["square-based pyramid", "cube"] : ["cube", "cylinder"])[int(0, 1)];
      const clues = { "square-based pyramid": "a square base and four triangular faces",
        cube: "six square faces that are all the same size", cylinder: "two flat, circular faces and a curved surface" };
      return question(
        `An owl's parcel has ${clues[shape]}. What shape is the parcel?`,
        "Picture the flat parts of the parcel. Think about what shape each of those parts would be.",
        `A ${shape} has ${clues[shape]}.`, shape,
        { options: ["cube", "cylinder", "square-based pyramid", "cone"] }
      );
    }],

    clock: ["spatial", "Reading clocks", (int, stretch) => {
      const hour = int(1, 12);
      const minute = (stretch ? int(1, 11) : int(1, 3) * 3) * 5;
      const shown = (h, m) => `${h}:${String(m).padStart(2, "0")}`;
      return question(
        "The owls are meeting at the time on this clock. Which digital clock shows the same time?",
        "The short hand tells the hour. Count by fives around the clock to find the minutes on the long hand.",
        `The hour hand has passed ${hour}. The minute hand points to ${minute / 5}, which is ${minute / 5} groups of 5 minutes. It is ${shown(hour, minute)}.`,
        shown(hour, minute), { type: "select",
          options: [shown(hour, minute), shown(hour, (minute + 15) % 60),
            shown(hour % 12 + 1, minute), shown((hour + 10) % 12 + 1, minute)],
          visual: { type: "clock", hour, minute } }
      );
    }],

    garden: ["spatial", "Area & perimeter", (int, stretch) => {
      const rows = int(3, 5);
      const columns = int(4, stretch ? 8 : 6);
      const perimeter = rows * 2 + columns * 2;
      const area = rows * columns;
      const around = stretch && int(0, 1) === 1;
      const answer = around ? perimeter : area;
      return question(
        around ? `Luna needs a fence around this ${rows} m by ${columns} m garden. How many metres of fence does she need?` :
          "The owl paths are made of tiles. Each tile covers 1 square metre. What is the area of this path?",
        around ? "Walk around the outside. Add the lengths of all four sides." :
          "Area measures the space inside. Count each tile once or multiply rows by tiles in each row.",
        around ? `${rows} + ${columns} + ${rows} + ${columns} = ${perimeter} metres around the garden.` :
          `${rows} rows of ${columns} tiles cover ${area} square metres.`,
        answer, { type: "number", unit: around ? "metres" : "square metres",
          visual: { type: "tiles", rows, columns, label: `A rectangle of ${rows} rows and ${columns} columns` } }
      );
    }],

    patterns: ["algebra", "Growing patterns", (int, stretch) => {
      const growth = int(2, stretch ? 9 : 5);
      const start = int(2, stretch ? 18 : 9);
      const answer = start + 3 * growth;
      return question(
        `The library adds the same number of books each week. The first three counts are ${start}, ${start + growth}, and ${start + 2 * growth}. What is the next count?`,
        "Find how much the count grows from the first week to the second. Use the same rule one more time.",
        `The counts grow by ${growth} each time. Add ${growth} to ${start + 2 * growth} to get ${answer}.`,
        answer, { options: options(answer, [answer - 1, answer + 1, answer + growth]) }
      );
    }],

    equality: ["algebra", "Making equations balance", (int, stretch) => {
      const first = int(9, stretch ? 32 : 18);
      const difference = int(2, 8);
      const add = int(2, 7);
      const answer = difference + add;
      return question(
        `Pip has two number puzzles. Pick the number that makes both sides equal. ${first} + ? = ${first + difference} + ${add}`,
        "Find the total on the right first. How much does the left side need to reach that same total?",
        `${first + difference} + ${add} = ${first + answer}, and ${first} + ${answer} = ${first + answer}.`,
        answer, { type: "select", options: options(answer, [difference, add, answer + 1, first + answer]) }
      );
    }],

    code: ["algebra", "Coding & quarter-turns", (int, stretch) => {
      const forward = int(2, stretch ? 5 : 3);
      const across = int(1, forward - 1);
      const right = int(0, 1) === 1;
      const turn = `Turn ${right ? "right" : "left"} a quarter-turn`;
      return question(
        `Pip faces up on the map. The path goes up ${forward} spaces, then ${right ? "right" : "left"} ${across} ${across === 1 ? "space" : "spaces"} to the nest. Put the commands in order.`,
        "Follow the path with a finger. Move up first, turn to face along the path, then move again.",
        `Go forward ${forward}, turn ${right ? "right" : "left"} a quarter-turn, then go forward ${across} to reach the nest.`, null,
        { type: "order", answer: ["start", "turn", "finish"],
          options: [{ id: "start", label: `Move ${forward} spaces forward` },
            { id: "turn", label: turn }, { id: "finish", label: `Move ${across} ${across === 1 ? "space" : "spaces"} forward` }],
          visual: { type: "map", forward, across, right } }
      );
    }],

    charts: ["data", "Reading graphs", (int, stretch) => {
      const scale = stretch ? 5 : 2;
      const owls = int(2, 4);
      const foxes = owls + int(1, 2);
      const bears = owls - 1;
      const difference = (foxes - owls) * scale;
      const labels = ["Owl team", "Fox team", "Bear team"];
      const values = [owls, foxes, bears];
      const bars = stretch && int(0, 1) === 1;
      return question(
        stretch ? "The forest teams collected leaves. How many more leaves did the fox team collect than the owl team?" :
          "The forest teams collected leaves. How many leaves did the fox team collect?",
        bars ? `Each block along the scale is worth ${scale} leaves. Read the two teams' totals before comparing.` :
          `Use the key. Each leaf picture is worth ${scale} real leaves.`,
        stretch ? `The fox team collected ${foxes * scale}. The owl team collected ${owls * scale}. The difference is ${difference} leaves.` :
          `The fox team has ${foxes} pictures. Each is worth ${scale} leaves, so ${foxes} × ${scale} = ${foxes * scale} leaves.`,
        stretch ? difference : foxes * scale, { type: "number", unit: "leaves",
          visual: { type: bars ? "bars" : "pictograph", scale, labels, values } }
      );
    }],

    probability: ["data", "Describing chance", (int, stretch) => {
      const blue = int(2, 5);
      const red = int(2, 5);
      const events = stretch ? ["blue", "blue", "blue or red", "gold"] : ["blue or red", "gold"];
      const event = events[int(0, events.length - 1)];
      const answer = { gold: "Impossible", blue: blue === red ? "Equally likely" : blue > red ? "Likely" : "Unlikely",
        "blue or red": "Certain" }[event];
      return question(
        `Pip's bag has ${blue} blue counters and ${red} red counters. Without looking, Pip picks one counter. How likely is it to be ${event}?`,
        "Compare the counters that match with the ones that don't. Think about what could happen with the counters in the bag.",
        event === "gold" ? "There are no gold counters to pick. Picking gold is impossible." :
          event === "blue or red" ? "Every counter is blue or red. Picking one of those colours is certain." :
          `There are ${blue} blue counters and ${red} red counters. Picking blue is ${answer.toLowerCase()}.`,
        answer, { options: ["Impossible", "Unlikely", "Equally likely", "Likely", "Certain"] }
      );
    }],

    dataTable: ["data", "Reading a frequency table", (int, stretch) => {
      const first = int(4, stretch ? 13 : 7);
      const second = int(3, stretch ? 12 : 6);
      const third = int(2, stretch ? 9 : 5);
      const total = first + second + third;
      return question(
        `Each of ${total} owlets voted for one snack. One count is missing. How many voted for berries?`,
        "Add the two counts you can see. How many votes are still missing?",
        `${first} + ${third} = ${first + third}. Take that away from ${total} to find ${second} berry votes.`,
        second, { type: "number", unit: "votes", visual: { type: "table",
          rows: [["Apples", first], ["Berries", "?"], ["Crackers", third], ["Total", total]] } }
      );
    }]
  };

  const skillLabels = Object.fromEntries(Object.entries(skills).map(([id, [, label]]) => [id, label]));

  function makeRound(random, level, review) {
    const int = (min, max) => min + Math.floor(random() * (max - min + 1));
    const stretch = level !== "easy";
    const previous = new Set(review || []);
    const recipe = ["number", "spatial", "algebra", "data", "number"];
    const chosen = new Set();
    return recipe.map(category => {
      const available = Object.keys(skills).filter(id => skills[id][0] === category && !chosen.has(id));
      const preferred = available.filter(id => previous.has(id));
      const pool = preferred.length ? preferred : available;
      const skill = pool[int(0, pool.length - 1)];
      chosen.add(skill);
      const [group, , make] = skills[skill];
      const [badge, icon] = categories[group];
      const problem = { skill, badge, icon, ...make(int, stretch) };
      if (problem.options) {
        problem.options = shuffle(problem.options.map(option => typeof option === "string" ?
          { id: option, label: option } : option), random);
      }
      return problem;
    });
  }

  function node(tag, cls, text) {
    const result = document.createElement(tag);
    if (cls) result.className = cls;
    if (text != null) result.textContent = text;
    return result;
  }

  function describe(visual) {
    if (!visual) return "";
    switch (visual.type) {
      case "clock": return `Short hand between ${visual.hour} and ${visual.hour % 12 + 1}. Long hand on ${visual.minute / 5}.`;
      case "fraction": return `${visual.half} of ${visual.parts} equal sections are shaded.`;
      case "tiles": return visual.label;
      case "map": return `From Pip, go up ${visual.forward} spaces and ${visual.right ? "right" : "left"} ${visual.across} ${visual.across === 1 ? "space" : "spaces"}.`;
      case "table": return visual.rows.map(([label, count]) => `${label}: ${count}`).join(". ");
      default: return visual.labels.map((label, i) => `${label}: ${visual.values[i]} ${visual.type === "bars" ? "blocks" : "symbols"}`)
        .join(". ") + `. Each ${visual.type === "bars" ? "block" : "symbol"} represents ${visual.scale} leaves.`;
    }
  }

  function graphic(visual) {
    const panel = node("div", "math-visual " + visual.type);
    panel.setAttribute("role", "img");
    panel.setAttribute("aria-label", describe(visual));
    if (visual.type === "fraction" || visual.type === "tiles") {
      const columns = visual.parts || visual.columns;
      const count = visual.parts || visual.rows * columns;
      panel.style.setProperty("--columns", columns);
      for (let i = 0; i < count; i++) {
        panel.append(node("span", i < visual.half ? "shaded" : "", visual.symbol));
      }
    } else if (visual.type === "clock") {
      const face = node("div", "clock-face");
      for (let i = 1; i <= 12; i++) {
        const mark = node("span", "clock-mark", i);
        mark.style.left = `${50 + 40 * Math.sin(i * Math.PI / 6)}%`;
        mark.style.top = `${50 - 40 * Math.cos(i * Math.PI / 6)}%`;
        face.append(mark);
      }
      for (const [hand, rotation] of [["hour", visual.hour * 30 + visual.minute / 2], ["minute", visual.minute * 6]]) {
        const arm = node("span", "clock-hand " + hand);
        arm.style.transform = `rotate(${rotation}deg)`;
        face.append(arm);
      }
      face.append(node("span", "clock-center"));
      panel.append(face);
    } else if (visual.type === "map") {
      const columns = visual.across + 1;
      const start = visual.right ? 0 : visual.across;
      panel.style.setProperty("--columns", columns);
      for (let row = 0; row <= visual.forward; row++) {
        for (let column = 0; column < columns; column++) {
          const symbol = row === visual.forward && column === start ? "🐧" :
            row === 0 && column !== start && (column === 0 || column === columns - 1) ? "🪺" :
              row === 0 || column === start ? "·" : "";
          panel.append(node("span", symbol ? "path" : "", symbol));
        }
      }
    } else if (visual.type === "table") {
      const table = node("table");
      for (const [label, count] of visual.rows) {
        const row = node("tr");
        row.append(node("th", null, label), node("td", null, count));
        table.append(row);
      }
      panel.append(table);
    } else {
      for (const [i, label] of visual.labels.entries()) {
        const row = node("div", "chart-row");
        const marks = node("span", "chart-marks");
        for (let j = 0; j < visual.values[i]; j++) {
          marks.append(node("span", "chart-mark", visual.type === "bars" ? "" : "🍃"));
        }
        row.append(node("span", "chart-label", label), marks);
        panel.append(row);
      }
      if (visual.type === "bars") {
        const axis = node("div", "chart-axis");
        for (let i = 0; i <= Math.max(...visual.values); i++) {
          axis.append(node("span", null, i * visual.scale));
        }
        panel.append(axis);
      }
      panel.append(node("div", "chart-key", visual.type === "bars" ?
        `Each block = ${visual.scale} leaves` : `🍃 = ${visual.scale} leaves`));
    }
    return panel;
  }

  window.GradeThree = { makeRound, skillLabels, describe, graphic };
})();
