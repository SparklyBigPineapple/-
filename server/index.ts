import app from './app'
import { HOST, PORT } from './config'
import { DEMO_ACCOUNT } from './config'

app.listen(PORT, HOST, () => {
  console.log(`Project Hub listening at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`)
  console.log(`Initial account: ${DEMO_ACCOUNT.email}`)
})
