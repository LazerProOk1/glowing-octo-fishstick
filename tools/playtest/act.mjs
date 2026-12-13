import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const port = process.env.PT_PORT || '9333';
const out = fileURLToPath(new URL('./out/', import.meta.url));
const timeout = 30_000;
const keys = {
  Space: [' ', 32], Escape: ['Escape', 27], Enter: ['Enter', 13], Tab: ['Tab', 9],
  ArrowLeft: ['ArrowLeft', 37], ArrowUp: ['ArrowUp', 38],
  ArrowRight: ['ArrowRight', 39], ArrowDown: ['ArrowDown', 40],
  F3: ['F3', 114], F4: ['F4', 115], Equal: ['=', 187], Minus: ['-', 189],
  NumpadAdd: ['+', 107], NumpadSubtract: ['-', 109],
};

function keyParams(input) {
  let code = input;
  if (/^[a-z]$/i.test(code)) code = `Key${code.toUpperCase()}`;
  if (/^[0-9]$/.test(code)) code = `Digit${code}`;
  if (/^Key[A-Z]$/.test(code)) {
    return { code, key: code[3].toLowerCase(), windowsVirtualKeyCode: code.charCodeAt(3) };
  }
  if (/^Digit[0-9]$/.test(code)) {
    return { code, key: code[5], windowsVirtualKeyCode: code.charCodeAt(5) };
  }
  if (!Object.hasOwn(keys, code)) throw new Error(`Unsupported key: ${input}`);
  const [key, windowsVirtualKeyCode] = keys[code];
  return { code, key, windowsVirtualKeyCode, ...(code.startsWith('Numpad') && { isKeypad: true, location: 3 }) };
}

function number(input) {
  if (!input.trim() || !Number.isFinite(Number(input))) throw new Error(`Expected a number, got ${JSON.stringify(input)}`);
  return Number(input);
}

function parseCommands(args) {
  const groups = [[]];
  for (const arg of args) {
    if (arg === '--') groups.push([]);
    else groups.at(-1).push(arg);
  }
  return groups.map(([name, ...values]) => {
    const arity = { text: 0, reload: 0, click: 2, rclick: 2, dblclick: 2, move: 2,
      drag: 4, wheel: 3, key: 1, type: 1, wait: 1, eval: 1 };
    if (name === 'shot' ? values.length > 1 : !Object.hasOwn(arity, name) || values.length !== arity[name]) {
      throw new Error(`Invalid command: ${[name, ...values].join(' ') || '(empty)'}. See tools/playtest/README.md.`);
    }
    if (name === 'key') return [name, keyParams(values[0])];
    if (['click', 'rclick', 'dblclick', 'move', 'drag', 'wheel', 'wait'].includes(name)) {
      const numbers = values.map(number);
      if (name === 'wait' && (!Number.isInteger(numbers[0]) || numbers[0] < 0 || numbers[0] > 2_147_483_647)) {
        throw new Error('wait requires a non-negative integer number of milliseconds (max 2147483647)');
      }
      return [name, ...numbers];
    }
    return [name, ...values];
  });
}

function listen(socket, event, match, label, start = () => {}) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      socket.removeEventListener(event, onEvent);
      socket.removeEventListener('close', onDisconnect);
      socket.removeEventListener('error', onDisconnect);
    };
    const fail = (error) => { cleanup(); reject(error); };
    const onDisconnect = () => fail(new Error(`Chrome disconnected or was unreachable: ${label}`));
    const onEvent = (e) => {
      try {
        const packet = event === 'message' ? JSON.parse(e.data) : e;
        if (match(packet)) { cleanup(); resolve(packet); }
      } catch (error) {
        fail(error);
      }
    };
    const timer = setTimeout(() => fail(new Error(`Timed out: ${label}`)), timeout);
    socket.addEventListener(event, onEvent);
    socket.addEventListener('close', onDisconnect);
    socket.addEventListener('error', onDisconnect);
    try { start(); } catch (error) { fail(error); }
  });
}

async function saveShot(data, file) {
  const png = Buffer.from(data, 'base64');
  if (file !== undefined) {
    await writeFile(file, png);
    return file;
  }
  await mkdir(out, { recursive: true });
  const pattern = new RegExp(`^shot-${port}-(\\d+)\\.png$`);
  let last = 0;
  for (const name of await readdir(out)) {
    const matches = pattern.exec(name);
    if (matches) last = Math.max(last, Number(matches[1]));
  }
  for (let n = last + 1; ; n++) {
    const path = join(out, `shot-${port}-${n}.png`);
    try {
      await writeFile(path, png, { flag: 'wx' });
      return relative(process.cwd(), path);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
}

async function play(socket, commands) {
  let id = 0;
  const send = async (method, params = {}) => {
    const request = { id: ++id, method, params };
    const reply = await listen(socket, 'message', (p) => p.id === request.id, method,
      () => socket.send(JSON.stringify(request)));
    if (reply.error) throw new Error(`${method}: ${reply.error.message}`);
    return reply.result;
  };
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const mouse = (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, ...extra });

  // Headless window dimensions can include browser chrome; pin CSS and screenshot pixels 1:1.
  const width = Number(process.env.PT_W ?? 1600), height = Number(process.env.PT_H ?? 900);
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });

  for (const [command, x, y, x2, y2] of commands) {
    switch (command) {
      case 'shot': {
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        console.log(await saveShot(data, x));
        break;
      }
      case 'text': {
        const text = await evaluate('document.body?.innerText ?? ""');
        console.log(text.replace(/\n(?:[^\S\n]*\n)+/g, '\n\n').trim().slice(0, 4000));
        break;
      }
      case 'click':
      case 'rclick':
      case 'dblclick': {
        const button = command === 'rclick' ? 'right' : 'left';
        const buttons = button === 'right' ? 2 : 1;
        await mouse('mouseMoved', x, y);
        for (let clickCount = 1; clickCount <= (command === 'dblclick' ? 2 : 1); clickCount++) {
          await mouse('mousePressed', x, y, { button, buttons, clickCount });
          await mouse('mouseReleased', x, y, { button, buttons: 0, clickCount });
        }
        break;
      }
      case 'move': await mouse('mouseMoved', x, y); break;
      case 'drag': {
        await mouse('mouseMoved', x, y);
        await mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 });
        for (let step = 1; step <= 10; step++) {
          const t = step / 10;
          await mouse('mouseMoved', x + (x2 - x) * t, y + (y2 - y) * t, { buttons: 1 });
        }
        await mouse('mouseReleased', x2, y2, { button: 'left', buttons: 0, clickCount: 1 });
        break;
      }
      case 'wheel': await mouse('mouseWheel', x, y, { deltaX: 0, deltaY: x2 }); break;
      case 'key':
        await send('Input.dispatchKeyEvent', { type: 'keyDown', ...x });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...x });
        break;
      case 'type': await send('Input.insertText', { text: x }); break;
      case 'wait': await delay(x); break;
      case 'eval': console.log((JSON.stringify(await evaluate(x)) ?? 'undefined').slice(0, 4000)); break;
      case 'reload':
        await send('Page.enable');
        await Promise.all([
          listen(socket, 'message', (p) => p.method === 'Page.loadEventFired', 'page load after reload'),
          send('Page.reload'),
        ]);
        await send('Page.disable');
        break;
    }
  }
}

let socket;
try {
  if (!/^[1-9][0-9]{0,4}$/.test(port) || Number(port) > 65535) throw new Error('PT_PORT must be 1–65535');
  const commands = parseCommands(process.argv.slice(2));
  const response = await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`CDP endpoint returned HTTP ${response.status}`);
  const page = (await response.json()).find((target) => target.type === 'page');
  if (!page?.webSocketDebuggerUrl) throw new Error(`No debuggable Chrome page on port ${port}`);
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await listen(socket, 'open', () => true, 'opening Chrome WebSocket');
  await play(socket, commands);
} catch (error) {
  const message = error.cause?.code === 'ECONNREFUSED' ? `Chrome is not listening on port ${port}. Run tools/playtest/launch.sh first.` : error.message;
  console.error(`playtest: ${message}`);
  process.exitCode = 1;
} finally {
  socket?.close();
}
