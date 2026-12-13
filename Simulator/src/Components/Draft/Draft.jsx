import { Button, Image, DraftNavbar, DeckBuilder, SideBar, TagControls, useTagActions } from "../";
import { useState, useEffect } from "react";
import { sendMessage, getSeatToken } from "../../Services";
import './draft.css'
import styles from './Draft.module.css'


export const Draft = ({
  connection,
  token,
  main,
  side,
  commanders,
  seatToken,
  showMain,
  setShowMain,
  selectedCards,
  setSelectedCards,
  selectedCommanders,
  setSelectedCommanders,
  lastClicked,
  setLastClicked,
  curveOfMain,
  setCurveOfMain,
  curveOfDisplayed,
  setCurveOfDisplayed,
  maxManaValue,
  setMaxManaValue,
  commanderColorIdentity,
  mainColorIdentity,
  showDeckbuilder,
  setShowDeckbuilder,
  cardsToDisplay,
  setCardsToDisplay,
  typeFilter,
  setTypeFilter,
  colorFilterPos,
  colorFilterNeg,
  setColorFilterPos,
  setColorFilterNeg,
  canalDredger,
  queues,
  pack,
  setPack,
  round,
  wizardSelection,
  partnerRules,
  playerTags
}) => {

  const [pick, setPick] = useState(0)
  const [statsButton, setStatsButton] = useState(false);
  const [tagFlow, setTagFlow] = useState({ step: 'idle', tags: [] });


  useEffect(() => {
    if (!seatToken) {
      getSeatToken(connection)
    }
    // Only once, when the draft view opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    setStatsButton(main.concat(side).concat(commanders).length > 5);
  }, [main, side, commanders]);

  useEffect(() => {

    const newMaxManaValue = Math.max(...main.concat(side).concat(commanders).map(obj => obj.mana_value));
    setMaxManaValue(newMaxManaValue);

    const mainWithoutLands = main.filter(card => !card.types.includes("Land"))
    const newCurveOfMain = Array.from({ length: newMaxManaValue + 1 }, (_, index) => mainWithoutLands.concat(commanders).filter(card => card.mana_value === index).length);

    setCurveOfMain(newCurveOfMain)
    setCurveOfDisplayed(newCurveOfMain);

  }, [main, side, commanders, setMaxManaValue, setCurveOfMain, setCurveOfDisplayed])


  const selectCards = (card) => {

    setSelectedCommanders([])
    setLastClicked(card)

    if (selectedCards.includes(card)) {
      setSelectedCards(selectedCards.filter(c => c !== card))
    } else {
      setSelectedCards([...selectedCards, card])
    }
  }

  const moveCards = () => {

    if (selectedCards.length === 0) {
      alert("No card selected")
    } else {
      const message = {
        token: token,
        type: "Move Cards",
        cards: selectedCards,
        to: showMain ? ("side") : ("main"),
        from: showMain ? ("main") : ("side")
      };
      sendMessage(connection, message)
    }
    setSelectedCards([])
  }

  const selectCommander = (card) => {
    setSelectedCards([])
    setLastClicked(card)
    setSelectedCommanders([card])
  }

  const renderPickButtons = () => {
    if (canalDredger === "F" || (pack && pack.length > 1)) {
      return (
        <>
          {tagFlow.step === 'idle' && (
            <div className={styles.pickButtons}>
              <Button
                name="Pick to main"
                className="button"
                onClick={() => { if (pick) confirmPick("main"); else alert("No card selected"); }}
              />
              <Button
                name="Pick to main with tags"
                className="button"
                onClick={() => { if (pick) setTagFlow({ step: 'enterTag', tags: [], zone: 'main' }); else alert("No card selected"); }}
              />
              <Button
                name="Pick to side"
                className="button"
                onClick={() => { if (pick) confirmPick("side"); else alert("No card selected"); }}
              />
              <Button
                name="Pick to side with tags"
                className="button"
                onClick={() => { if (pick) setTagFlow({ step: 'enterTag', tags: [], zone: 'side' }); else alert("No card selected"); }}
              />
            </div>
          )}

          {tagFlow.step === 'enterTag' && (
            <TagControls
              playerTags={playerTags}
              onConfirm={(tags) => confirmPick(tagFlow.zone, tags)}
              onCancel={() => {
                setTagFlow({ step: 'idle', tags: [] });
              }}
            />
          )}
        </>
      );

    } else {
      return <Button name="Give" className="button" onClick={() => giveAway()} />;
    }
  }

  const confirmPick = (target, tags = tagFlow.tags) => {
    const message = {
      type: "Pick",
      card: pick,
      zone: target,
      tags,
      token: token
    };
    sendMessage(connection, message);
    setPick(0);
    setPack([]);
    setTagFlow({ step: 'idle', tags: [] });
  }


  const { tagSelectedCards, removeTagFromCard } = useTagActions(connection, token, selectedCards, setSelectedCards);

  function renderSideBar() {
    return (
      <>
        <SideBar
          lastClicked={lastClicked}
          token={token}
          seatToken={seatToken}
          showMain={showMain}
          selectedCommanders={selectedCommanders}
          commanderColorIdentity={commanderColorIdentity}
          commanders={commanders}
          mainColorIdentity={mainColorIdentity}
          main={main}
          side={side}
          selectedCards={selectedCards}
          selectCards={selectCards}
          selectCommander={selectCommander}
          moveCards={moveCards}
          setShowMain={setShowMain}
          setSelectedCards={setSelectedCards}
          connection={connection}
          partnerRules={partnerRules}
          removeTagFromCard={removeTagFromCard}
        />
      </>
    )
  }

  function renderNavbar() {
    return (
      <>
        <DraftNavbar
          onClickNavbar={() => setShowDeckbuilder(!showDeckbuilder)}
          buttonName={showDeckbuilder ? ("Show Draft") : ("Show Stats")}
          queues={queues}
          statsButton={statsButton}
          round={round}
        />
      </>
    )
  }

  const wizardSelector = (wizardSelection) => {
    const wizards = {
      1: "HOW CAN THIS TAKE SO LONG?!",
      2: "Someone is taking their time...",
      3: "Zzzzz...",
    };
    const wizardImages = {
      1: "/wizards/velho_waiting_angry.png",
      2: "/wizards/velho_waiting_sigh.png",
      3: "/wizards/velho_waiting_yawn.png",
    };

    return (
    <div className={styles.wizardWrapper}>
      <img src={wizardImages[wizardSelection]} alt="Wizard" className={styles.wizardImage} />
      <div className={styles.wizardText}>
        {wizards[wizardSelection] || "Default Placeholder"}
      </div>
    </div>
    )

  };

  const giveAway = () => {
    if (pick) {
      const message = {
        type: "Give Last Card",
        card: pick,
        token: token,
      }
      sendMessage(connection, message)
      setPick(0)
      setPack([])
    } else {
      console.log("No card picked")
    }
  }


  if (!showDeckbuilder) {
    if (pack && pack.length > 0) {
      return (
        <>
          {renderSideBar()}
          <div className={styles.main}>
            {renderNavbar()}
            <>
              {renderPickButtons()}
              <table className={styles.pack}>
                <tbody>
                  {pack.reduce((rows, card, index) => {
                    if (index % 5 === 0) rows.push([]);
                    rows[rows.length - 1].push(
                      <td
                        key={index}
                        className={pick === card.id ? styles.selected : styles.card}
                        onClick={() => {
                          if (tagFlow.step === 'idle') setPick(card.id);
                        }}
                      >
                        <Image imageUrl={card.image_url} backsideUrl={card.backside_image_url} />
                      </td>
                    );
                    return rows;
                  }, []).map((row, rowIndex) => (
                    <tr key={rowIndex}>{row}</tr>
                  ))}
                </tbody>
              </table>
            </>
          </div>
        </>
      );
    } else {
      return (
        <>
          {renderSideBar()}
          <div className={styles.main}>
            {renderNavbar()}
            <div className={styles.noPackHeader}>
              <h1>Draft</h1>
            </div>
            <div className={styles.noPack}>
              <h2>Waiting for pack</h2>
            </div>
            <div className={styles.noPackWizard}>
              {wizardSelector(wizardSelection)}
            </div>
          </div>
        </>
      );
    }
  } else {
    return (
      <>
        {renderSideBar()}
        <div className={styles.main}>
          {renderNavbar()}
          <DeckBuilder
            main={main}
            side={side}
            commanders={commanders}
            showMain={showMain}
            selectedCards={selectedCards}
            selectCards={selectCards}
            cardsToDisplay={cardsToDisplay}
            setCardsToDisplay={setCardsToDisplay}
            typeFilter={typeFilter}
            setTypeFilter={setTypeFilter}
            curveOfMain={curveOfMain}
            setCurveOfMain={setCurveOfMain}
            curveOfDisplayed={curveOfDisplayed}
            setCurveOfDisplayed={setCurveOfDisplayed}
            maxManaValue={maxManaValue}
            setMaxManaValue={setMaxManaValue}
            commanderColorIdentity={commanderColorIdentity}
            showDeckbuilder={showDeckbuilder}
            colorFilterPos={colorFilterPos}
            colorFilterNeg={colorFilterNeg}
            setColorFilterPos={setColorFilterPos}
            setColorFilterNeg={setColorFilterNeg}
            playerTags={playerTags}
            tagSelectedCards={tagSelectedCards}
            setSelectedCards={setSelectedCards}
          />
        </div>
      </>
    )
  }
}