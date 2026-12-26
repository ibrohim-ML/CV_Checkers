"""CV Checkers (shashka) uchun mahalliy server.

`python3 -m http.server` bilan bir xil, faqat brauzerga fayllarni keshda saqlamaslikni aytadi.
Oddiy serverda Chrome eski CSS/JS ni xotiradan olib qolishi mumkin: kod yangilanganda sahifa
buzilib ko'rinadi. Bu yerda har safar yangi fayl beriladi (o'zgarmagan bo'lsa — tezkor 304).

Ishga tushirish (loyiha papkasida):
    python3 serve.py            # http://127.0.0.1:8000
    python3 serve.py 8080       # boshqa port
"""

import http.server
import os
import sys


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


class Server(http.server.ThreadingHTTPServer):
    # Sahifa birdaniga o'nlab fayl so'raydi. Standart navbat (5) to'lib qolsa, ulanish rad etiladi va
    # modullardan biri yuklanmay, tugmalar umuman ishlamay qoladi.
    request_queue_size = 128


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    try:
        server = Server(("127.0.0.1", port), NoCacheHandler)
    except OSError as err:
        if err.errno in (48, 98):  # macOS / Linux: port band
            print(f"{port}-port band: server allaqachon ishlab turgan bo'lishi mumkin.")
            print(f"Brauzerda http://127.0.0.1:{port} ni oching yoki boshqa port bering: python3 serve.py 8080")
            sys.exit(1)
        raise
    print(f"CV Checkers: http://127.0.0.1:{port}  (to'xtatish: Ctrl + C)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer to'xtatildi.")


if __name__ == "__main__":
    main()
