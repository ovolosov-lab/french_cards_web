french.ваш-домен.ru {
    # Статика: фронтенд (SPA/PWA) и аудиофайлы
    handle_path /media/* {
        root * /var/www/french_cards/media
        header Cache-Control "no-cache"
        file_server
    }

    # Все API-запросы идут в FastAPI
    handle /api/* {
        reverse_proxy 127.0.0.1:8000
    }

    # Сам одностраничник
    handle {
        root * /var/www/french_cards/frontend
        try_files {path} /index.html
        file_server
    }
}
