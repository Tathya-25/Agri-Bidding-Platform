import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cropPlaceholderSvg } from '../db/seedAssets.ts';
import { MAX_IMAGE_BYTES } from '../../shared/constants.ts';
import {
  assertError,
  Client,
  countRows,
  IMAGE_BYTES,
  imageFile,
  orderForm,
  postOrder,
  registerUser,
  startTestApp,
  type TestApp,
} from './helpers.ts';

let app: TestApp;
let producer: Client;
let bidder: Client;

before(async () => {
  app = startTestApp();
  producer = (await registerUser(app.base, { role: 'producer' })).client;
  bidder = (await registerUser(app.base, { role: 'bidder' })).client;
});
after(() => app.close());

const ordersDir = () => path.join(app.uploadsDir, 'orders');
const uploadedFiles = () => (fs.existsSync(ordersDir()) ? fs.readdirSync(ordersDir()) : []);

test('JPEG, PNG and WebP photos are stored under a UUID name and served back', async () => {
  const cases = [
    ['jpeg', 'image/jpeg', 'jpg'],
    ['png', 'image/png', 'png'],
    ['webp', 'image/webp', 'webp'],
  ] as const;
  for (const [key, mime, ext] of cases) {
    const order = await postOrder(producer, {}, imageFile(IMAGE_BYTES[key], mime, '../../evil name.exe'));
    assert.match(order.imageUrl!, new RegExp(`^/media/orders/[0-9a-f-]{36}\\.${ext}$`));
    assert.equal(order.imageIsPlaceholder, false);

    const res = await bidder.request('GET', order.imageUrl!);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), mime);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.match(res.headers.get('cache-control')!, /private/);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), IMAGE_BYTES[key]);
  }
  assert.equal(uploadedFiles().length, 3);
});

test('the stored type follows the content, not the name or declared type', async () => {
  const order = await postOrder(producer, {}, imageFile(IMAGE_BYTES.png, 'image/jpeg', 'photo.jpg'));
  assert.match(order.imageUrl!, /\.png$/);
});

test('SVG, disguised and oversized files are refused, with nothing written', async () => {
  const files = uploadedFiles().length;
  const orders = countRows('SELECT COUNT(*) AS n FROM work_orders');
  const jpegOf = (size: number) => Buffer.concat([IMAGE_BYTES.jpeg, Buffer.alloc(size - IMAGE_BYTES.jpeg.length)]);
  const send = (bytes: Buffer, mime: string, name: string) =>
    producer.request('POST', '/api/work-orders', orderForm({}, imageFile(bytes, mime, name)));

  await assertError(await send(IMAGE_BYTES.svg, 'image/svg+xml', 'a.svg'), 415, 'UNSUPPORTED_IMAGE_TYPE');
  await assertError(await send(IMAGE_BYTES.svg, 'image/jpeg', 'a.jpg'), 415, 'UNSUPPORTED_IMAGE_TYPE');
  await assertError(await send(Buffer.from('just some text, no image at all'), 'image/png', 'a.png'), 415, 'UNSUPPORTED_IMAGE_TYPE');
  await assertError(await send(Buffer.alloc(0), 'image/png', 'empty.png'), 415, 'UNSUPPORTED_IMAGE_TYPE');
  await assertError(await send(Buffer.from('%PDF-1.7'), 'application/pdf', 'a.pdf'), 415, 'UNSUPPORTED_IMAGE_TYPE');
  await assertError(await send(jpegOf(MAX_IMAGE_BYTES + 1), 'image/jpeg', 'big.jpg'), 413, 'FILE_TOO_LARGE');
  assert.equal(uploadedFiles().length, files);
  assert.equal(countRows('SELECT COUNT(*) AS n FROM work_orders'), orders);

  // Exactly at the limit is fine.
  assert.equal((await send(jpegOf(MAX_IMAGE_BYTES), 'image/jpeg', 'max.jpg')).status, 201);
});

test('a second file or an unexpected field is refused', async () => {
  const two = orderForm({}, imageFile(IMAGE_BYTES.png, 'image/png', 'a.png'));
  two.append('image', imageFile(IMAGE_BYTES.png, 'image/png', 'b.png'));
  await assertError(await producer.request('POST', '/api/work-orders', two), 400, 'BAD_UPLOAD');

  const wrongField = orderForm();
  wrongField.append('avatar', imageFile(IMAGE_BYTES.png, 'image/png', 'a.png'));
  await assertError(await producer.request('POST', '/api/work-orders', wrongField), 400, 'BAD_UPLOAD');
});

test('seeded SVG placeholders are served, but cannot run scripts', async () => {
  const name = `${crypto.randomUUID()}.svg`;
  fs.mkdirSync(ordersDir(), { recursive: true });
  fs.writeFileSync(path.join(ordersDir(), name), cropPlaceholderSvg('Wheat', 'Jagraon'));

  const res = await bidder.request('GET', `/media/orders/${name}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/svg+xml');
  assert.match(res.headers.get('content-security-policy')!, /default-src 'none'.*sandbox/);
  assert.match(await res.text(), /<svg/);
});

test('media needs a session, and only well-formed order file names exist', async () => {
  const order = await postOrder(producer, {}, imageFile(IMAGE_BYTES.jpeg, 'image/jpeg', 'a.jpg'));
  await assertError(await new Client(app.base).request('GET', order.imageUrl!), 401, 'UNAUTHENTICATED');

  fs.mkdirSync(path.join(app.uploadsDir, 'proofs'), { recursive: true });
  const proof = `${crypto.randomUUID()}.jpg`;
  fs.writeFileSync(path.join(app.uploadsDir, 'proofs', proof), IMAGE_BYTES.jpeg);
  fs.writeFileSync(path.join(ordersDir(), 'notes.txt'), 'private');

  for (const url of [
    `/media/orders/${crypto.randomUUID()}.jpg`, // unknown file
    '/media/orders/notes.txt',
    `/media/orders/..%2fproofs%2f${proof}`,
    `/media/orders/..%5cproofs%5c${proof}`,
    '/media/orders/..%2f..%2fagribids.db',
    `/media/proofs/${proof}`, // proofs are not public to signed-in users
    '/media/orders/',
  ]) {
    await assertError(await bidder.request('GET', url), 404, 'NOT_FOUND');
  }
});
