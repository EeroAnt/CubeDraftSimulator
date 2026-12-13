
import { sendMessage } from '../../Services'
import { LobbyFailed, LobbyFull, LobbySuccess, DraftStarted } from '../'
import styles from './Lobby.module.css'


export const Lobby = ({ connection, numberOfPlayers, owner, token, playersInLobby, lobbyMode, playerList, setMode, hasNPC }) => {

  const startDraft = () => {
    const message = {
      type: "Start Draft",
      token: token
    }
    sendMessage(connection, message)
  }

  return (
      <div className={styles.main}>
      {lobbyMode == "LobbySuccess" &&
       (<LobbySuccess 
          owner={owner}
          token={token}
          playersInLobby={playersInLobby}
          numberOfPlayers={numberOfPlayers}
          startDraft={startDraft}
          playerList={playerList}
          connection={connection}
          hasNPC={hasNPC}
       />)}
      {lobbyMode == "LobbyFull" && (<LobbyFull setMode={setMode} />)}
      {lobbyMode == "DraftStarted" && (<DraftStarted setMode={setMode}/>)}
      {lobbyMode == "LobbyFailed" && (<LobbyFailed setMode={setMode} />)}
      </div>
  )

}