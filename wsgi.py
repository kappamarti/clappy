"""Punto d'ingresso per PythonAnywhere: from wsgi import application"""
from app import create_app

application = create_app()
