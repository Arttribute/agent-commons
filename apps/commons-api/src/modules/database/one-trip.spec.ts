import { createServer, type Server, type Socket } from 'node:net';
import type { AddressInfo } from 'node:net';
import postgres from 'postgres';

/**
 * The patch in patches/postgres@3.4.5.patch sends a query with plain values in
 * one trip. Without it every such query waits for the server twice.
 */
describe('database round trips', () => {
  let server: Server;
  let sql: ReturnType<typeof postgres>;
  /** The message types that arrived together, one entry per trip. */
  let trips: string[];

  const message = (type: string, body = Buffer.alloc(0)) => {
    const head = Buffer.alloc(5);
    head.write(type);
    head.writeInt32BE(body.length + 4, 1);
    return Buffer.concat([head, body]);
  };
  const ready = message('Z', Buffer.from('I'));

  beforeEach(async () => {
    trips = [];
    server = createServer((socket: Socket) => {
      let started = false;
      socket.on('error', () => undefined);
      socket.on('data', (data) => {
        if (!started) {
          started = true;
          socket.write(Buffer.concat([message('R', Buffer.alloc(4)), ready]));
          return;
        }
        let types = '';
        for (let at = 0; at < data.length; at += data.readInt32BE(at + 1) + 1)
          types += String.fromCharCode(data[at]);
        trips.push(types);
        const parameters = Buffer.alloc(6);
        parameters.writeInt16BE(1);
        parameters.writeInt32BE(25, 2);
        const replies: Record<string, Buffer> = {
          P: message('1'),
          D: Buffer.concat([message('t', parameters), message('n')]),
          B: message('2'),
          E: message('C', Buffer.from('SELECT 0\0')),
          S: ready,
        };
        socket.write(Buffer.concat([...types].map((type) => replies[type] ?? Buffer.alloc(0))));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    sql = postgres({
      host: '127.0.0.1',
      port: (server.address() as AddressInfo).port,
      max: 1,
      fetch_types: false,
    });
  });

  afterEach(async () => {
    await sql.end({ timeout: 1 });
    await new Promise((resolve) => server.close(resolve));
  });

  it('sends plain values together with the query', async () => {
    await sql.unsafe('select $1, $2, $3, $4', ['text', 7, true, null]);
    expect(trips.filter((types) => types !== 'X')).toEqual(['PDBES']);
  });

  it('still asks for types first when a value needs them', async () => {
    await sql.unsafe('select $1', [Buffer.from('bytes')]);
    expect(trips.filter((types) => types !== 'X')).toEqual(['PDH', 'BES']);
  });

  it('runs one query at a time on a connection', async () => {
    await Promise.all([sql.unsafe('select $1', ['a']), sql.unsafe('select $1', ['b'])]);
    expect(trips.filter((types) => types !== 'X')).toEqual(['PDBES', 'PDBES']);
  });
});
