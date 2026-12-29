"""Generate a short-lived TLS identity used only by the loopback SMTP test."""
import datetime as dt
import ipaddress
from pathlib import Path
from cryptography import x509
from cryptography.x509.oid import NameOID
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives import hashes,serialization
folder=Path(__file__).resolve().parents[1]/'temp'
folder.mkdir(exist_ok=True)
now=dt.datetime.now(dt.timezone.utc)
key=rsa.generate_private_key(public_exponent=65537,key_size=2048)
nm=x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,'localhost')])
cert=(x509.CertificateBuilder().subject_name(nm).issuer_name(nm)
 .public_key(key.public_key()).serial_number(x509.random_serial_number())
 .not_valid_before(now-dt.timedelta(minutes=10)).not_valid_after(now+dt.timedelta(hours=2))
 .add_extension(x509.SubjectAlternativeName([x509.DNSName('localhost'),x509.IPAddress(ipaddress.ip_address('127.0.0.1'))]),critical=False)
 .sign(key,hashes.SHA256()))
(folder/'loopback-test.key').write_bytes(key.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))
(folder/'loopback-test.pem').write_bytes(cert.public_bytes(serialization.Encoding.PEM))
