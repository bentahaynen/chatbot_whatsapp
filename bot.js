import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} from "@whiskeysockets/baileys";
import P from "pino";
import qrcode from "qrcode-terminal";
import fs from "fs";

const MESAI_BASLANGIC = 9;
const MESAI_BITIS = 20;
const DB_FILE = "./users.json";

let sock;
let reconnecting = false;

// Kullanıcı veritabanı
function loadUsers() {
  if (!fs.existsSync(DB_FILE)) return {};
  return JSON.parse(fs.readFileSync(DB_FILE));
}
function saveUsers(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

// Mesai kontrolü
function mesaiIcindeMi() {
  const saat = new Date().getHours();
  return saat >= MESAI_BASLANGIC && saat < MESAI_BITIS;
}

// Randevu tarih doğrulama
function validateDate(input) {
  const regex = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2})$/;
  const match = input.match(regex);
  if (!match) return null;

  const [_, day, month, year, hour, minute] = match;
  const date = new Date(`${year}-${month}-${day}T${hour}:${minute}:00`);
  if (isNaN(date.getTime())) return null;
  if (date < new Date()) return null;
  return date;
}

// Ana Menü Mesajı
function mainMenuText() {
  return (
`Merhaba 👋  

Size daha hızlı yardımcı olabilmemiz için aşağıdaki seçeneklerden birini yazabilirsiniz:

1️⃣ Hizmetler ve Fiyat Bilgisi  
2️⃣ Randevu Oluşturma  
3️⃣ Kurumsal Bilgi  
4️⃣ Adres ve Konum  

Ana menüye dönmek için istediğiniz zaman *menü* yazabilirsiniz.`
  );
}

// Başlat
async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState("auth");
  const { version } = await fetchLatestBaileysVersion();

  sock = makeWASocket({
    version,
    logger: P({ level: "silent" }),
    auth: state,
    browser: ["WA-BOT", "Chrome", "2.0.0"]
  });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", ({ connection, qr }) => {
    if (qr) qrcode.generate(qr, { small: true });
    if (connection === "open") {
      console.log("✅ Profesyonel Ticari Bot Aktif");
      reconnecting = false;
    }
    if (connection === "close" && !reconnecting) {
      reconnecting = true;
      setTimeout(() => startBot(), 3000);
    }
  });

  sock.ev.on("messages.upsert", async (m) => {
    try {
      const msg = m.messages?.[0];
      if (!msg || msg.key.fromMe) return;

      const sender = msg.key.remoteJid;
      const text =
        msg.message?.conversation ||
        msg.message?.extendedTextMessage?.text ||
        "";
      if (!text) return;

      const cleanText = text.trim();
      const lower = cleanText.toLowerCase();

      const users = loadUsers();
      const number = sender.split("@")[0];

      if (!users[number]) {
        users[number] = {
          stage: "menu",
          lastReplyType: null
        };
      }

      // Mesai dışı uyarı
      if (!mesaiIcindeMi()) {
        if (users[number].lastReplyType !== "mesai") {
          await sock.sendMessage(sender, {
            text:
              "⏰ Şu anda mesai saatleri dışındayız.\n" +
              "Çalışma saatlerimiz 09:00 - 20:00 arasındadır.\n" +
              "Mesajınız kaydedildi, en kısa sürede dönüş yapılacaktır."
          });
          users[number].lastReplyType = "mesai";
          saveUsers(users);
        }
        return;
      }

      // Direkt selamlama
      if (lower.includes("merhaba") || lower.includes("selam")) {
        users[number].stage = "menu";
        users[number].lastReplyType = "menu";
        saveUsers(users);
        await sock.sendMessage(sender, { text: mainMenuText() });
        return;
      }

      // Ana menüye dön
      if (lower === "menü") {
        users[number].stage = "menu";
        users[number].lastReplyType = "menu";
        saveUsers(users);
        await sock.sendMessage(sender, { text: mainMenuText() });
        return;
      }

      // MENÜ AKIŞI
      if (users[number].stage === "menu") {
        if (cleanText === "1") {
          users[number].stage = "service_info";
          users[number].lastReplyType = "service_info";
          saveUsers(users);

          await sock.sendMessage(sender, {
            text:
`Hizmetlerimiz:

🌐 Web Tasarım & Yazılım
Modern, performans odaklı ve mobil uyumlu web çözümleri.  
Başlangıç fiyatı: 15.000₺

📈 SEO & Dijital Pazarlama
Google sıralamalarında yükselmek için kapsamlı optimizasyon hizmeti.  
Aylık: 8.000₺

🧠 Yazılım Danışmanlığı
Proje analizi, planlama ve sistem mimarisi danışmanlığı.  
Saatlik: 2.000₺

Detay almak istediğiniz hizmetin adını yazabilirsiniz.`
          });
          return;
        }

        if (cleanText === "2") {
          users[number].stage = "awaiting_date";
          users[number].lastReplyType = "awaiting_date";
          saveUsers(users);

          await sock.sendMessage(sender, {
            text:
              "Randevu oluşturmak için lütfen tarihi şu formatta yazınız:\n\n" +
              "GG.AA.YYYY SS:DD\nÖrnek: 18.03.2026 15:30"
          });
          return;
        }

        if (cleanText === "3") {
          if (users[number].lastReplyType !== "corporate") {
            await sock.sendMessage(sender, {
              text:
`Firmamız yazılım ve dijital çözümler alanında profesyonel hizmet vermektedir.  
Projeler müşteri analizi ve sürdürülebilir yapı prensibine göre geliştirilir.  
Şeffaf fiyat politikası ve teknik destek önceliğimizdir.`
            });
            users[number].lastReplyType = "corporate";
            saveUsers(users);
          }
          return;
        }

        if (cleanText === "4") {
          if (users[number].lastReplyType !== "address") {
            await sock.sendMessage(sender, {
              text:
`Ofis Adresimiz:

📍 İstanbul / Kadıköy  

Google Maps linki için talep gönderebilirsiniz.`
            });
            users[number].lastReplyType = "address";
            saveUsers(users);
          }
          return;
        }

        // Menüde yanlış giriş
        await sock.sendMessage(sender, { text: mainMenuText() });
        return;
      }

      // RANDEVU AŞAMASI
      if (users[number].stage === "awaiting_date") {
        const date = validateDate(cleanText);
        if (!date) {
          await sock.sendMessage(sender, {
            text:
              "Geçersiz tarih formatı.\nGG.AA.YYYY SS:DD\nÖrn: 18.03.2026 15:30"
          });
          return;
        }

        users[number].stage = "menu";
        users[number].lastReplyType = "appointment_done";
        saveUsers(users);

        await sock.sendMessage(sender, {
          text:
            `Randevunuz başarıyla oluşturuldu.\n\n` +
            `📅 ${date.toLocaleString("tr-TR")}\n` +
            `Belirtilen tarihte görüşmek üzere!`
        });
        return;
      }

    } catch (err) {
      console.log("❌ Hata:", err);
    }
  });
}

startBot();
