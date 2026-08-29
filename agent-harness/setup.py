"""Compatibility entry point for editable installs with pip older than 21.3."""

from setuptools import find_packages, setup


setup(
    name="lovpen-cli",
    version="0.27.2",
    description='Render Lovpen Markdown as standalone or browser-derived WeChat HTML and inspect its publishing resources.',
    packages=find_packages("src"),
    package_dir={"": "src"},
    package_data={"lovpen_cli": ["cli_spec.json", "node_backend.mjs"]},
    entry_points={
        "console_scripts": ["lovpen-cli=lovpen_cli.cli:main"],
    },
    install_requires=[],
    python_requires=">=3.9",
)
