"""アプリを起動する入口。Flaskの起動コマンドがこのファイルのappを読み込む。
実際の初期化はapp/__init__.pyのcreate_appに任せる。
"""
# appから、ここで使うcreate_appを読み込む。
from app import create_app

# Flaskアプリ本体に、create_appを呼び出した結果を設定する。
app = create_app()
