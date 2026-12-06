import net from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { messageIdFor, sendViaSmtp, type SmtpSettings } from "../../src/lib/email/provider";

type Behaviour = "ok" | "tempfail-rcpt" | "drop-during-data";

/** A minimal SMTP server that speaks just enough of the protocol for nodemailer. */
function fakeSmtp(behaviour: Behaviour): Promise<{ port: number; messages: string[]; close: () => Promise<void> }> {
  const messages: string[] = [];
  const server = net.createServer((socket) => {
    let buffer = "";
    let inData = false;
    let data = "";
    socket.write("220 fake.test ESMTP\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      while (buffer.length) {
        if (inData) {
          const end = buffer.indexOf("\r\n.\r\n");
          if (end === -1) { data += buffer; buffer = ""; if (behaviour === "drop-during-data") socket.destroy(); return; }
          data += buffer.slice(0, end);
          buffer = buffer.slice(end + 5);
          inData = false;
          if (behaviour === "drop-during-data") { socket.destroy(); return; }
          messages.push(data);
          socket.write("250 2.0.0 OK queued\r\n");
          continue;
        }
        const nl = buffer.indexOf("\r\n");
        if (nl === -1) return;
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 2);
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === "EHLO" || cmd === "HELO") socket.write("250-fake.test\r\n250 8BITMIME\r\n");
        else if (cmd === "MAIL") socket.write("250 2.1.0 OK\r\n");
        else if (cmd === "RCPT") socket.write(behaviour === "tempfail-rcpt" ? "451 4.3.0 Try again later\r\n" : "250 2.1.5 OK\r\n");
        else if (cmd === "DATA") { inData = true; data = ""; socket.write("354 Go ahead\r\n"); }
        else if (cmd === "RSET") socket.write("250 OK\r\n");
        else if (cmd === "QUIT") { socket.write("221 Bye\r\n"); socket.end(); return; }
        else socket.write("502 Not implemented\r\n");
      }
    });
    socket.on("error", () => {});
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const port = (server.address() as net.AddressInfo).port;
      resolve({ port, messages, close: () => new Promise((r) => server.close(() => r())) });
    });
  });
}

const settings = (port: number): SmtpSettings => ({ host: "127.0.0.1", port, secure: false, ignoreTLS: true, from: "Sprout2STEM Recruitment <recruitment@example.org>" });
const email = { to: "applicant@demo.sprout2stem.test", subject: "Your interview", text: "Synthetic test message.", idempotencyKey: "reminder-24h:abc" };

let close: (() => Promise<void>) | undefined;
afterEach(async () => { await close?.(); close = undefined; });

describe("SMTP email (organization Gmail)", () => {
  it("reports sent only when the server accepts the message, with a Message-ID derived from the idempotency key", async () => {
    const srv = await fakeSmtp("ok");
    close = srv.close;
    const res = await sendViaSmtp(settings(srv.port), email);
    expect(res).toEqual({ status: "sent", provider: "smtp", providerMessageId: messageIdFor(email.idempotencyKey, "recruitment@example.org") });
    expect(srv.messages).toHaveLength(1);
    expect(srv.messages[0]).toContain(`Message-ID: ${messageIdFor(email.idempotencyKey, "recruitment@example.org")}`);
    expect(srv.messages[0]).toContain("Subject: Your interview");
  });

  it("retries a temporary refusal that happened before the message was handed over", async () => {
    const srv = await fakeSmtp("tempfail-rcpt");
    close = srv.close;
    const res = await sendViaSmtp(settings(srv.port), { ...email, idempotencyKey: "k2" });
    expect(res).toMatchObject({ status: "failed", retryable: true });
    expect(srv.messages).toHaveLength(0);
  });

  it("never retries when the connection drops while the message is being sent (it might have arrived)", async () => {
    const srv = await fakeSmtp("drop-during-data");
    close = srv.close;
    const res = await sendViaSmtp(settings(srv.port), { ...email, idempotencyKey: "k3" });
    expect(res).toMatchObject({ status: "failed", retryable: false });
  });

  it("retries when the server can't be reached at all", async () => {
    const srv = await fakeSmtp("ok");
    const port = srv.port;
    await srv.close();
    const res = await sendViaSmtp(settings(port), { ...email, idempotencyKey: "k4" });
    expect(res).toMatchObject({ status: "failed", retryable: true });
  });
});
