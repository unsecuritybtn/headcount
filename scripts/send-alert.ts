import { readFileSync } from "fs";
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";

const serviceAccount = JSON.parse(
  readFileSync("./serviceAccountKey.json", "utf8")
);

initializeApp({ credential: cert(serviceAccount) });

const db = getFirestore();

async function sendEmergencyAlert() {
  const activeSnap = await db
    .collection("emergencies")
    .where("active", "==", true)
    .get();

  const activeCount = String(activeSnap.size);
  if (activeSnap.empty) {
    console.log("No active emergencies found. Nothing sent.");
    return;
  }

  const latestDoc = activeSnap.docs[0];
  const emergency = latestDoc.data();

  const tokensSnap = await db.collection("fcmTokens").get();
  const tokens = tokensSnap.docs
    .map((d) => d.data().token as string)
    .filter(Boolean);

  if (tokens.length === 0) {
    console.log("No FCM tokens found in Firestore.");
    return;
  }

  const title = emergency.title || "UN Safety Alert";
  const body = emergency.message || "Please submit your headcount status.";

  const response = await getMessaging().sendEachForMulticast({
    tokens,
    notification: { title, body },
    data: {
      emergencyId: latestDoc.id,
      unreportedCount: activeCount,
    },
    webpush: {
      headers: { Urgency: "high" },
    },
  });

  console.log(
    `✅ Sent to ${response.successCount}/${tokens.length} devices (active emergencies: ${activeCount}).`
  );

  const deletes: Promise<unknown>[] = [];
  response.responses.forEach((res, idx) => {
    if (
      !res.success &&
      res.error?.code === "messaging/registration-token-not-registered"
    ) {
      const badDoc = tokensSnap.docs.find((d) => d.data().token === tokens[idx]);
      if (badDoc) deletes.push(badDoc.ref.delete());
    }
  });
  await Promise.all(deletes);
}

sendEmergencyAlert().catch((err) => {
  console.error("❌ Error sending alert:", err);
  process.exit(1);
});
