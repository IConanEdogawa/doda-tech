"""Re-export of bot/operations.py. Import either path; the bot file is the source."""

from _shared import load

exec(load(__file__), globals())
