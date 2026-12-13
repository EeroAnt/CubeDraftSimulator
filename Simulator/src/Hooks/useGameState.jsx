import { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import useWebSocket from 'react-use-websocket'
import { decrypt, reconnect, sendMessage } from '../Services'

// The server closes a connection with this code when the same tab has
// connected again (see evictStaleEntries in Server/service/DraftSetup.js).
const REPLACED_CLOSE_CODE = 4000

export const useGameState = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [mode, setMode] = useState(() => searchParams.get("m") || "Home")
  const [homeMode, setHomeMode] = useState(() => searchParams.get("h") || "Login");
  const [numberOfPlayers, setNumberOfPlayers] = useState(() => searchParams.get("n") || 1);
  const [username, setUsername] = useState(() => searchParams.get("u") || "");
  const [owner, setOwner] = useState(() => searchParams.get("o") || "F");
  const [token, setToken] = useState(() => searchParams.get("d") || "");
  const [main, setMain] = useState([])
  const [side, setSide] = useState([])
  const [commanders, setCommanders] = useState([])
  const [seatToken, setSeatToken] = useState(() => searchParams.get("s") || "");
  const [showMain, setShowMain] = useState(true)
  const [selectedCards, setSelectedCards] = useState([])
  const [selectedCommanders, setSelectedCommanders] = useState([])
  const [lastClicked, setLastClicked] = useState({})
  const [curveOfMain, setCurveOfMain] = useState([])
  const [curveOfDisplayed, setCurveOfDisplayed] = useState([])
  const [maxManaValue, setMaxManaValue] = useState(0)
  const [commanderColorIdentity, setCommanderColorIdentity] = useState(["C"])
  const [mainColorIdentity, setMainColorIdentity] = useState(["C"])
  const [showDeckbuilder, setShowDeckbuilder] = useState(false)
  const [cardsToDisplay, setCardsToDisplay] = useState([])
  const [typeFilter, setTypeFilter] = useState(["All"])
  const [colorFilterPos, setColorFilterPos] = useState([])
  const [colorFilterNeg, setColorFilterNeg] = useState([])
  const [decryptedMessage, setDecryptedMessage] = useState("")
  const [canalDredger, setCanalDredger] = useState(() => searchParams.get("cd") || "F");
  const [draftInitiated, setDraftInitiated] = useState(false)
  const [playersInLobby, setPlayersInLobby] = useState(() => searchParams.get("p") || 0)
  const [drafts, setDrafts] = useState([])
  const [lobbyMode, setLobbyMode] = useState("")
  const [playerList, setPlayerList] = useState([])
  const [queues, setQueues] = useState([])
  const [pack, setPack] = useState([])
  const [round, setRound] = useState(() => searchParams.get("r") || 0)
  const [wizardSelection, setWizardSelection] = useState(1)
  const [hasNPC, setHasNPC] = useState(false);
  const [partnerRules, setPartnerRules] = useState(0)
  const [playerTags, setPlayerTags] = useState([])
  const [hasConnected, setHasConnected] = useState(false)
  const [lastCloseCode, setLastCloseCode] = useState(null)
  // const [lastAcked, setLastAcked] = useState("")

  useEffect(() => {
    setWizardSelection(Math.floor(Math.random() * 3) + 1)
  }, [round])

  useEffect(() => {
    setWizardSelection(Math.floor(Math.random() * 3) + 1)
  }, [])

  const arraysEqualById = (a, b) =>
    Array.isArray(a) &&
    Array.isArray(b) &&
    a.length === b.length &&
    a.every((val, i) => val.id === b[i].id);

  useEffect(() => {
    if (commanders.length === 0) {
      setCommanderColorIdentity(["C"])
    } else if (commanders.length === 1) {
      setCommanderColorIdentity(commanders[0].color_identity.split(""))
    } else {
      const combined = commanders[0].color_identity.split("").concat(commanders[1].color_identity.split(""))
      const unique = [...new Set(combined)]
      unique.length < 2 ? setCommanderColorIdentity(unique) : setCommanderColorIdentity(unique.filter(color => color !== "C"))
    }
  }, [commanders])

  useEffect(() => {
    if (main.length === 0) {
      setMainColorIdentity(["C"])
    } else if (main.length === 1) {
      setMainColorIdentity(main[0].color_identity.split(""))
    } else {
      const combined = main.map(card => card.color_identity.split("")).flat()
      const unique = [...new Set(combined)]
      unique.length < 2 ? setMainColorIdentity(unique) : setMainColorIdentity(unique.filter(color => color !== "C"))
    }
  }, [main])

  useEffect(() => {
    if (mode === "Home") {
      setSearchParams({ u: username, d: token, h: homeMode });
    } else if (mode === "Lobby") {
      setSearchParams({ u: username, d: token, n: numberOfPlayers, p: playersInLobby, s: seatToken, o: owner });
    } else if (mode === "Draft") {
      setSearchParams({ u: username, d: token, s: seatToken, r: round, o: owner, cd: canalDredger, m: "Draft" });
    } else if (mode === "Post Draft") {
      setSearchParams({ u: username, d: token, s: seatToken, o: owner, m: "Waiting" });
    }
    // setSearchParams changes whenever the URL does, so listing it would
    // rewrite the URL in an endless loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username, token, numberOfPlayers, playersInLobby, seatToken, canalDredger, owner, mode, homeMode]);

  useEffect(() => {
    if (!decryptedMessage) return;
    if (decryptedMessage.ackToken) {
      const message = {
        type: "Ack",
        ackToken: decryptedMessage.ackToken,
      }
      sendMessage(connection, message)
    }
    if (decryptedMessage.status === "No Draft") {
      alert("No draft found")
      setMode("Home")
      return
    }
    if (decryptedMessage.type === "Deckbuilding" && mode !== "Post Draft") {
      // Already on the deckbuilding screen (a reconnect): stay there, the
      // cards follow in a Picked Cards message.
      setMode("Waiting")
    }
    switch (mode) {
      case "Home":
        if (homeMode === "Join") {
          if (decryptedMessage.drafts) {
            const filteredDrafts = decryptedMessage.drafts.filter(draft => draft !== null && draft.players > 0);
            setDrafts(filteredDrafts)
          }
        }
        if (homeMode === "Create") {
          if (decryptedMessage.status === "OK" && decryptedMessage.type === "Playerlist") {
            setMode("Lobby")
          }
          if (decryptedMessage.status === "Setup OK") {
            setMode("Lobby")
          } else if (decryptedMessage.status === "Setup Failed") {
            console.log(decryptedMessage.errors)
            alert("Setup failed")
            setDraftInitiated(false)
          }
        }
        break;
      case "Waiting":
        if (decryptedMessage.status === "OK" && decryptedMessage.type === "Playerlist") {
          setMode("Lobby")
        }
        if (decryptedMessage.status === "Setup OK") {
          setMode("Lobby")
        } else if (decryptedMessage.status === "Setup Failed") {
          console.log(decryptedMessage.errors)
          alert("Setup failed")
          setDraftInitiated(false)
        }
        if (decryptedMessage.status === "OK" && decryptedMessage.type === "Picked Cards") {
          handlePickedCards(decryptedMessage)
          setTimeout(() => setMode("Post Draft"), 200)
        }
        break;
      case "Lobby":
        if (decryptedMessage.players) {
          const numPlayers = Object.keys(decryptedMessage.players).length;
          setPlayersInLobby(numPlayers)
          setPlayerList(decryptedMessage.players)
          if (decryptedMessage.hasNPC) {
            setHasNPC(true);
          } else {
            setHasNPC(false);
          }
          if (lobbyMode !== "LobbySuccess") {
            setLobbyMode("LobbySuccess")
          }
        } else if (decryptedMessage.type === "Exported Draft" && decryptedMessage.draft) {
          const blob = new Blob(
            [JSON.stringify(decryptedMessage.draft, null, 2)],
            { type: "application/json" }
          );
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = "draft-export.json";
          a.click();
          URL.revokeObjectURL(url);
        } else if (decryptedMessage.status === "OK" && decryptedMessage.type === "Start Draft") {
          setMode("Draft")
        } else if (decryptedMessage.status === "Draft Already Started") {
          setLobbyMode("DraftStarted")
        } else if (decryptedMessage.status === "Lobby Full") {
          setLobbyMode("LobbyFull")
        } else if (decryptedMessage.status != "OK") {
          setLobbyMode("LobbyFailed")
        }
        break;
      case "Draft":
        if (decryptedMessage.status === "OK" && decryptedMessage.type === "DraftState") {
          setQueues(decryptedMessage.queues)
          if (decryptedMessage.state) {
            const payload = decryptedMessage.state
            setSeatToken(payload.seat)
            setPartnerRules(payload.partnerRules)
            setPlayerTags(payload.playerTags)
            if (!arraysEqualById(payload.main, main)) {
              setMain(payload.main)
            }
            if (!arraysEqualById(payload.commanders, commanders)) {
              setCommanders(payload.commanders)
            }
            if (!arraysEqualById(payload.side, side)) {
              setSide(payload.side)
            }
            setPack(payload.packAtHand)
            setRound(payload.round)
            setCanalDredger(payload.canalDredger === "true" ? "T" : "F");
          }
        } else if (decryptedMessage.type === "Picked Cards") {
          handlePickedCards(decryptedMessage)
        } else if (decryptedMessage.type === "End Draft") {

          setMode("DeckBuilder")

        } else if (decryptedMessage.type === "Post Draft") {

          setMode("Post Draft")

        }
        break;
      case "DeckBuilder":
        if (decryptedMessage.type === "Picked Cards") {
          handlePickedCards(decryptedMessage)
        }
        break;
      case "Post Draft":
        if (decryptedMessage.type === "Picked Cards") {
          handlePickedCards(decryptedMessage)
        }
        break;
      default:
        console.warn("Unhandled message in mode", mode, ":", decryptedMessage)
        break;
    }
    // Handle each message exactly once. Listing the state read above (mode,
    // main, ...) would re-handle the last message whenever that changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [decryptedMessage])

  const messageQueue = [];
  const [isProcessing, setIsProcessing] = useState(false);

  const processQueue = () => {
    if (messageQueue.length === 0) {
      setIsProcessing(false);
      return;
    }
    setIsProcessing(true);
    const nextMessage = messageQueue.shift();
    setDecryptedMessage(nextMessage);
    setTimeout(() => {
      processQueue();
    }, 0);
  };

  function handlePickedCards(data) {
    setMain(data.main)
    setSide(data.side)
    setCommanders(data.commanders)
    setPlayerTags(data.playerTags)
    const newLastClicked = [...data.main, ...data.side, ...data.commanders].find(card => card.id === lastClicked.id)
    // {} means "nothing clicked": after a reload nothing has been, and
    // SideBar can't render undefined.
    setLastClicked(newLastClicked || {})
  }

  function sanitizeJsonString(str) {
    // Replace all non-printable control characters except \n, \t
    return str.replace(/[^\u0020-\u007E\r\n\t]/g, ' ');
  }

  function deepSanitizeStrings(obj) {
    if (typeof obj === 'string') {
      return sanitizeJsonString(obj);
    } else if (Array.isArray(obj)) {
      return obj.map(deepSanitizeStrings);
    } else if (obj && typeof obj === 'object') {
      const result = {};
      for (const key in obj) {
        result[key] = deepSanitizeStrings(obj[key]);
      }
      return result;
    }
    return obj;
  }
  const connection = useWebSocket(import.meta.env.VITE_REACT_APP_WS_URL, {
    share: true,
    onOpen: async () => {
      console.log("Connecting to:", import.meta.env.VITE_REACT_APP_WS_URL);
      setHasConnected(true)
      setLastCloseCode(null)
      const { message, newMode } = await reconnect(username, token, seatToken, setUsername, setToken, setSeatToken)
      sendMessage(connection, message)
      // A seat token sends us to Draft, but a player who is already past
      // the draft (or loading it after a reload) stays put until the server
      // says where they are, so the draft view doesn't flash up.
      const pastDraft = newMode === "Draft" &&
        (mode === "Post Draft" || mode === "Waiting")
      if (mode !== newMode && !pastDraft) {
        setMode(newMode)
      }
    },
    onClose: (e) => {
      console.log('closed', e.code)
      setLastCloseCode(e.code)
    },
    // Reconnect after a dropped connection; onOpen then rejoins the lobby
    // or seat from the URL, as a page reload would. Code 4000 means the
    // server replaced this connection with a newer one from the same tab
    // (or a duplicate of it), so reconnecting would only kick that one off.
    shouldReconnect: (e) => e.code !== REPLACED_CLOSE_CODE,
    reconnectAttempts: 50,
    reconnectInterval: (attempt) => Math.min(1000 * 2 ** attempt, 10000),
    onError: (e) => console.log('error', e),
    onMessage: (e) => {
      const key = import.meta.env.VITE_MY_ENCRYPTION;
      const { message } = JSON.parse(e.data);
      const decrypted = decrypt(message, key);
      const sanitizedDecrypted = sanitizeJsonString(decrypted);
      try {
        const parsed = JSON.parse(sanitizedDecrypted);
        const cleanParsed = deepSanitizeStrings(parsed);
        messageQueue.push(cleanParsed);
        if (!isProcessing) {
          processQueue();
        }
      } catch (err) {
        console.error("‼️ JSON parse failed:", err.message);
        for (let i = 0; i < decrypted.length; i++) {
          const code = decrypted.charCodeAt(i);
          if (code < 32 || code === 127) {
            console.warn(`Control char at ${i}: \\u${code.toString(16).padStart(4, '0')}`);
          }
        }
        console.log("Decrypted string:", decrypted);
      }
    }
  })

  // readyState 1 is OPEN. Only show a problem once we have been connected.
  const connectionStatus = !hasConnected || connection.readyState === 1
    ? "open"
    : lastCloseCode === REPLACED_CLOSE_CODE ? "replaced" : "reconnecting"

  return {
    connectionStatus,
    mode, setMode,
    homeMode, setHomeMode,
    numberOfPlayers, setNumberOfPlayers,
    username, setUsername,
    owner, setOwner,
    token, setToken,
    main,
    side,
    commanders,
    seatToken,
    round,
    showMain, setShowMain,
    selectedCards, setSelectedCards,
    selectedCommanders, setSelectedCommanders,
    lastClicked, setLastClicked,
    curveOfMain, setCurveOfMain,
    curveOfDisplayed, setCurveOfDisplayed,
    maxManaValue, setMaxManaValue,
    commanderColorIdentity,
    mainColorIdentity,
    showDeckbuilder, setShowDeckbuilder,
    cardsToDisplay, setCardsToDisplay,
    typeFilter, setTypeFilter,
    colorFilterPos, setColorFilterPos,
    colorFilterNeg, setColorFilterNeg,
    canalDredger,
    draftInitiated, setDraftInitiated,
    playersInLobby, setPlayersInLobby,
    drafts,
    lobbyMode,
    playerList,
    queues,
    pack, setPack,
    connection,
    wizardSelection,
    hasNPC,
    partnerRules, setPartnerRules,
    playerTags
  };
}