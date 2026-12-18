# Message Dump

A small local server you can POST messages to, with a live web UI for reading them.
It has no dependencies; you only need Node.js 20 or newer.

```sh
npm start            # or: node server.js
```

It listens on `0.0.0.0:7777` and prints the local and network URLs. Open one in a browser
to see messages arrive live.

## Dumping messages

`POST /dump` stores a message. `POST /api/messages` does the same thing. The title is
optional and defaults to "Untitled".

```sh
# JSON
curl localhost:7777/dump -H 'Content-Type: application/json' \
  -d '{"title": "Hello", "message": "It works!"}'

# Raw body, title in the query string (or an X-Title header)
echo "Build finished" | curl --data-binary @- 'localhost:7777/dump?title=CI'

# Form fields or a file upload (the file name becomes the title if none is given)
curl -d 'title=Deploy&message=v1.4.2 is live' localhost:7777/dump
curl -F title='App log' -F file=@app.log localhost:7777/dump
```

In JSON or form data the message can be sent as `message`, `text`, `body` or `content`.
A JSON object with none of those fields is stored whole, and so is JSON that isn't an
object. Large numbers keep their exact digits.

## API

| Method   | Path                     | Description                                         |
| -------- | ------------------------ | --------------------------------------------------- |
| `POST`   | `/dump`                  | Store a message                                     |
| `GET`    | `/api/messages?q=&limit=` | List messages, newest first, with optional search  |
| `GET`    | `/api/messages/:id`      | One message, including its full body                |
| `GET`    | `/api/messages/:id/raw`  | Only the body. Add `?download` to save it as a file |
| `DELETE` | `/api/messages/:id`      | Delete one message                                  |
| `DELETE` | `/api/messages`          | Delete every message                                |
| `GET`    | `/api/events`            | Live updates as Server-Sent Events                  |

## Configuration

| Variable         | Default                | Meaning                          |
| ---------------- | ---------------------- | -------------------------------- |
| `PORT`           | `7777`                 | Port to listen on                |
| `HOST`           | `0.0.0.0`              | Address to bind                  |
| `DATA_FILE`      | `./data/messages.json` | Where messages are stored        |
| `MAX_BODY_BYTES` | `5242880` (5 MB)       | Largest message accepted         |

## Web UI

- Messages appear the moment they arrive. Each title gets its own colour, and messages are grouped by day.
- JSON is pretty-printed with syntax highlighting. You can switch to the raw text.
- Fold any JSON object or array from the gutter. A folded block shows a summary such as
  `{ … 3 keys }`, and Fold all / Unfold all handle everything at once.
- Find in message highlights every match, with a match count, next/previous and a
  match-case toggle. Matches inside folded blocks unfold when you step to them. While the
  list is filtered, the same words are highlighted in the open message.
- Search the list, copy, open raw, download and delete. Line wrapping can be turned on or off.
- Light and dark themes, plus a layout that works on a phone.

### Keyboard

| Key                     | Action                                      |
| ----------------------- | ------------------------------------------- |
| `/`                     | Search the message list                     |
| `j` / `k`               | Next / previous message                     |
| `f` or `Ctrl`/`Cmd`+`F` | Find in message (press again for the browser's own find) |
| `Enter` / `Shift+Enter` | Next / previous match, inside the find box  |
| `n` / `N`               | Next / previous match                       |
| `z` / `Shift+Z`         | Fold all / unfold all                       |
| `c`                     | Copy the message                            |
| `w`                     | Toggle line wrapping                        |
| `Esc`                   | Clear the find or search box, or go back    |

## Security

There is no authentication. Anyone who can reach the port can read, add and delete
messages, so only run it on networks you trust. Other websites open in your browser can
post messages but cannot read or delete them.

## License

[MIT](LICENSE)
