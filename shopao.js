import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
    getAuth,
    onAuthStateChanged,
    signInWithEmailAndPassword,
    signOut
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
    addDoc,
    collection,
    deleteDoc,
    doc,
    getFirestore,
    limit,
    onSnapshot,
    orderBy,
    query,
    serverTimestamp,
    setDoc
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

const firebaseConfig = {
    apiKey: "AIzaSyAhU8n5zxyuJakvcM6Rt5KcSayw0ixNsX0",
    authDomain: "prvct-dc023.firebaseapp.com",
    projectId: "prvct-dc023",
    appId: "1:888110027228:web:2269c3534d4602aae23f19"
};

const accounts = {
    "yxlr.": { email: "yxlr@chat.invalid", name: "Yxlr." },
    "shopao": { email: "shopao@chat.invalid", name: "shopao" }
};

const COMPOSER_EMOJIS = ["😀", "😃", "😄", "😁", "😆", "😅", "🤣", "😂", "😉", "😇", "😘", "😭", "😔", "🤍", "❤️"];
const DEFAULT_REACTION_EMOJIS = ["❤️", "😂", "😔", "😮", "🥹", "😗"];
const REACTION_EMOJIS = DEFAULT_REACTION_EMOJIS;

const loginScreen = document.getElementById("login-screen");
const chatScreen = document.getElementById("chat-screen");
const loginForm = document.getElementById("login-form");
const usernameInput = document.getElementById("username");
const passwordInput = document.getElementById("password");
const loginStatus = document.getElementById("login-status");
const signedInName = document.getElementById("signed-in-name");
const messagesElement = document.getElementById("messages");
const chatStatus = document.getElementById("chat-status");
const messageForm = document.getElementById("message-form");
const messageInput = document.getElementById("message-input");
const emojiToggle = document.getElementById("emoji-toggle");
const emojiPicker = document.getElementById("emoji-picker");
const signOutButton = document.getElementById("sign-out-button");
const loginButton = loginForm.querySelector('button[type="submit"]');

let auth = null;
let database = null;
let currentAccount = null;
let unsubscribeMessages = null;
const reactionListeners = new Map();
const reactionElements = new Map();
const reactionsByMessage = new Map();

function createEmojiButton(emoji, label, className) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = emoji;
    button.setAttribute("aria-label", label);
    button.title = label;
    return button;
}

[...new Set(COMPOSER_EMOJIS)].forEach((emoji) => {
    const button = createEmojiButton(emoji, `Insert ${emoji}`, "emoji-option");
    button.dataset.emoji = emoji;
    emojiPicker.append(button);
});

function renderReactionSummary(messageId, summaryElement) {
    summaryElement.replaceChildren();

    const reactionDocuments = reactionsByMessage.get(messageId) || [];
    const counts = new Map();
    let myEmoji = null;

    reactionDocuments.forEach((reactionDocument) => {
        const emoji = reactionDocument.data().emoji;
        if (!REACTION_EMOJIS.includes(emoji)) {
            return;
        }

        counts.set(emoji, (counts.get(emoji) || 0) + 1);
        if (reactionDocument.id === auth?.currentUser?.uid) {
            myEmoji = emoji;
        }
    });

    counts.forEach((count, emoji) => {
        const button = createEmojiButton(
            `${emoji} ${count}`,
            `${emoji}, ${count} reaction${count === 1 ? "" : "s"}${myEmoji === emoji ? ", selected by you" : ""}`,
            "message-reaction"
        );
        button.dataset.action = "toggle-reaction";
        button.dataset.messageId = messageId;
        button.dataset.emoji = emoji;
        button.setAttribute("aria-pressed", String(myEmoji === emoji));
        if (myEmoji === emoji) {
            button.classList.add("selected");
        }
        summaryElement.append(button);
    });
}

function stopListeningForReactions() {
    reactionListeners.forEach((unsubscribe) => unsubscribe());
    reactionListeners.clear();
    reactionElements.clear();
    reactionsByMessage.clear();
}

function syncReactionListeners(messageIds) {
    const visibleMessageIds = new Set(messageIds);

    reactionListeners.forEach((unsubscribe, messageId) => {
        if (!visibleMessageIds.has(messageId)) {
            unsubscribe();
            reactionListeners.delete(messageId);
            reactionsByMessage.delete(messageId);
        }
    });

    messageIds.forEach((messageId) => {
        if (reactionListeners.has(messageId)) {
            return;
        }

        const unsubscribe = onSnapshot(
            collection(database, "messages", messageId, "reactions"),
            (snapshot) => {
                reactionsByMessage.set(messageId, snapshot.docs);
                const summaryElement = reactionElements.get(messageId);
                if (summaryElement) {
                    renderReactionSummary(messageId, summaryElement);
                }
            },
            (error) => {
                console.error(`Could not load reactions for message ${messageId}:`, error);
                chatStatus.textContent = `Could not load reactions: ${error.message}`;
            }
        );
        reactionListeners.set(messageId, unsubscribe);
    });
}

function showLoginError(message) {
    loginStatus.textContent = message;
}

function renderMessages(snapshot) {
    messagesElement.replaceChildren();
    reactionElements.clear();
    const visibleMessageIds = [];

    snapshot.docs.slice().reverse().forEach((messageDocument) => {
        const message = messageDocument.data();
        if (typeof message.text !== "string" || typeof message.sender !== "string") {
            chatStatus.textContent = "A stored message has an invalid format.";
            return;
        }

        const messageElement = document.createElement("article");
        messageElement.className = message.sender === currentAccount.name
            ? "message mine"
            : "message";

        const senderElement = document.createElement("strong");
        senderElement.className = "message-sender";
        senderElement.textContent = message.sender === currentAccount.name
            ? "You"
            : message.sender;

        const textElement = document.createElement("p");
        textElement.className = "message-text";
        textElement.textContent = message.text;

        messageElement.append(senderElement, textElement);

        const reactionsElement = document.createElement("div");
        reactionsElement.className = "message-reactions";

        const summaryElement = document.createElement("div");
        summaryElement.className = "reaction-summary";
        reactionElements.set(messageDocument.id, summaryElement);
        renderReactionSummary(messageDocument.id, summaryElement);

        const pickerToggle = createEmojiButton("＋", "Add a reaction", "reaction-picker-toggle");
        pickerToggle.dataset.action = "toggle-reaction-picker";
        pickerToggle.dataset.messageId = messageDocument.id;
        pickerToggle.setAttribute("aria-expanded", "false");

        const pickerElement = document.createElement("div");
        pickerElement.className = "emoji-picker message-emoji-picker";
        pickerElement.setAttribute("role", "group");
        pickerElement.setAttribute("aria-label", "Choose a reaction");
        pickerElement.hidden = true;
        REACTION_EMOJIS.forEach((emoji) => {
            const button = createEmojiButton(emoji, `React with ${emoji}`, "emoji-option");
            button.dataset.action = "react";
            button.dataset.messageId = messageDocument.id;
            button.dataset.emoji = emoji;
            pickerElement.append(button);
        });

        reactionsElement.append(summaryElement, pickerToggle, pickerElement);
        visibleMessageIds.push(messageDocument.id);

        if (message.createdAt && typeof message.createdAt.toDate === "function") {
            const timeElement = document.createElement("time");
            timeElement.className = "message-time";
            timeElement.dateTime = message.createdAt.toDate().toISOString();
            timeElement.textContent = message.createdAt.toDate().toLocaleTimeString([], {
                hour: "numeric",
                minute: "2-digit"
            });
            messageElement.append(timeElement);
        }

        messageElement.append(reactionsElement);
        messagesElement.append(messageElement);
    });

    syncReactionListeners(visibleMessageIds);
    messagesElement.scrollTop = messagesElement.scrollHeight;
}

function listenForMessages() {
    if (unsubscribeMessages) {
        unsubscribeMessages();
    }

    const messagesQuery = query(
        collection(database, "messages"),
        orderBy("createdAt", "desc"),
        limit(100)
    );

    unsubscribeMessages = onSnapshot(
        messagesQuery,
        (snapshot) => {
            chatStatus.textContent = "";
            renderMessages(snapshot);
        },
        (error) => {
            console.error("Could not load chat messages:", error);
            chatStatus.textContent = `Could not load messages: ${error.message}`;
        }
    );
}

const configNeedsSetup = Object.values(firebaseConfig).some(
    (value) => value.startsWith("YOUR_")
);

if (configNeedsSetup) {
    loginButton.disabled = true;
    showLoginError("Add your Firebase web app config to shopao.js to enable sign-in.");
} else {
    try {
        const app = initializeApp(firebaseConfig);
        auth = getAuth(app);
        database = getFirestore(app);

        onAuthStateChanged(auth, (user) => {
            if (!user) {
                if (unsubscribeMessages) {
                    unsubscribeMessages();
                    unsubscribeMessages = null;
                }
                stopListeningForReactions();
                currentAccount = null;
                chatScreen.hidden = true;
                loginScreen.hidden = false;
                return;
            }

            const userEmail = user.email ? user.email.toLowerCase() : "";
            currentAccount = Object.values(accounts).find(
                (account) => account.email === userEmail
            );

            if (!currentAccount) {
                showLoginError("This account is not allowed to use this chat.");
                signOut(auth).catch((error) => {
                    console.error("Could not sign out an unapproved account:", error);
                    showLoginError(`Could not sign out: ${error.message}`);
                });
                return;
            }

            loginStatus.textContent = "";
            signedInName.textContent = currentAccount.name;
            loginScreen.hidden = true;
            chatScreen.hidden = false;
            listenForMessages();
        });
    } catch (error) {
        console.error("Could not initialize Firebase:", error);
        showLoginError(`Firebase setup error: ${error.message}`);
        loginButton.disabled = true;
    }
}

loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (!auth) {
        showLoginError("Firebase is not configured yet.");
        return;
    }

    const username = usernameInput.value.trim().toLowerCase();
    const account = accounts[username];

    if (!account) {
        showLoginError("Invalid username or password.");
        return;
    }

    loginButton.disabled = true;
    showLoginError("");

    try {
        await signInWithEmailAndPassword(auth, account.email, passwordInput.value);
        passwordInput.value = "";
    } catch (error) {
        console.error("Sign-in failed:", error);
        showLoginError(
            error.code === "auth/invalid-credential"
                ? "Invalid username or password."
                : `Sign-in failed: ${error.message}`
        );
    } finally {
        loginButton.disabled = false;
    }
});

messageForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const text = messageInput.value.trim();
    if (!text) {
        return;
    }
    if (!auth || !auth.currentUser || !currentAccount) {
        chatStatus.textContent = "Sign in again before sending a message.";
        return;
    }

    const sendButton = messageForm.querySelector('button[type="submit"]');
    sendButton.disabled = true;
    chatStatus.textContent = "";

    try {
        await addDoc(collection(database, "messages"), {
            text,
            sender: currentAccount.name,
            createdAt: serverTimestamp()
        });
        messageInput.value = "";
        messageInput.focus();
    } catch (error) {
        console.error("Could not send chat message:", error);
        chatStatus.textContent = `Could not send message: ${error.message}`;
    } finally {
        sendButton.disabled = false;
    }
});

emojiToggle.addEventListener("click", () => {
    emojiPicker.hidden = !emojiPicker.hidden;
    emojiToggle.setAttribute("aria-expanded", String(!emojiPicker.hidden));
});

emojiPicker.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
        return;
    }

    const button = target.closest("button[data-emoji]");
    if (!(button instanceof HTMLButtonElement)) {
        return;
    }

    const emoji = button.dataset.emoji;
    if (!emoji) {
        return;
    }

    const start = messageInput.selectionStart ?? messageInput.value.length;
    const end = messageInput.selectionEnd ?? start;
    const updatedValue = `${messageInput.value.slice(0, start)}${emoji}${messageInput.value.slice(end)}`;
    if (updatedValue.length > messageInput.maxLength) {
        chatStatus.textContent = "The message is too long to add another emoji.";
        return;
    }

    messageInput.value = updatedValue;
    const caretPosition = start + emoji.length;
    messageInput.focus();
    messageInput.setSelectionRange(caretPosition, caretPosition);
});

messagesElement.addEventListener("click", async (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
        return;
    }

    const button = target.closest("button[data-action]");
    if (!(button instanceof HTMLButtonElement)) {
        return;
    }

    const { action, messageId, emoji } = button.dataset;
    if (!messageId) {
        return;
    }

    if (action === "toggle-reaction-picker") {
        const picker = button.parentElement.querySelector(".message-emoji-picker");
        const isOpening = picker.hidden;
        messagesElement.querySelectorAll(".message-emoji-picker").forEach((otherPicker) => {
            otherPicker.hidden = true;
        });
        messagesElement.querySelectorAll(".reaction-picker-toggle").forEach((toggle) => {
            toggle.setAttribute("aria-expanded", "false");
        });
        picker.hidden = !isOpening;
        button.setAttribute("aria-expanded", String(isOpening));
        return;
    }

    if (action !== "react" && action !== "toggle-reaction") {
        return;
    }
    if (!emoji || !REACTION_EMOJIS.includes(emoji)) {
        return;
    }

    const picker = button.closest(".message-reactions").querySelector(".message-emoji-picker");
    if (picker) {
        picker.hidden = true;
        button.closest(".message-reactions")
            .querySelector(".reaction-picker-toggle")
            .setAttribute("aria-expanded", "false");
    }

    const user = auth?.currentUser;
    if (!user || !currentAccount) {
        chatStatus.textContent = "Sign in again before reacting to a message.";
        return;
    }

    const existingReaction = (reactionsByMessage.get(messageId) || [])
        .find((reactionDocument) => reactionDocument.id === user.uid);
    const reactionReference = doc(database, "messages", messageId, "reactions", user.uid);

    try {
        if (existingReaction?.data().emoji === emoji) {
            await deleteDoc(reactionReference);
        } else {
            await setDoc(reactionReference, {
                emoji,
                updatedAt: serverTimestamp()
            });
        }
        chatStatus.textContent = "";
    } catch (error) {
        console.error("Could not save message reaction:", error);
        chatStatus.textContent = `Could not save reaction: ${error.message}`;
    }
});

signOutButton.addEventListener("click", async () => {
    if (!auth) {
        return;
    }

    try {
        await signOut(auth);
        emojiPicker.hidden = true;
        emojiToggle.setAttribute("aria-expanded", "false");
    } catch (error) {
        console.error("Could not sign out:", error);
        chatStatus.textContent = `Could not sign out: ${error.message}`;
    }
});