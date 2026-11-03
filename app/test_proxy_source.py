import os
import unittest
from unittest.mock import patch
import proxy_source

class ProxySourceTests(unittest.TestCase):
    def test_untrusted_peer_cannot_spoof_limit_key(self):
        with patch.dict(os.environ,{'JOINNOW_TRUSTED_PROXY_CIDRS':'172.30.240.2/32'}):
            self.assertEqual(proxy_source.effective('203.0.113.4','198.51.100.5'),'203.0.113.4')
    def test_only_trusted_proxy_and_single_valid_address(self):
        with patch.dict(os.environ,{'JOINNOW_TRUSTED_PROXY_CIDRS':'172.30.240.2/32'}):
            self.assertEqual(proxy_source.effective('172.30.240.2','198.51.100.5'),'198.51.100.5')
            self.assertEqual(proxy_source.effective('172.30.240.2','198.51.100.5, 203.0.113.4'),'172.30.240.2')
            self.assertEqual(proxy_source.effective('172.30.240.2','malformed'),'172.30.240.2')
class RenderProxyTests(__import__('unittest').TestCase):
    def test_render_context_and_private_peer_are_both_required(self):
        from unittest.mock import patch
        import os,proxy_source
        with patch.dict(os.environ,{'RENDER':'false'}):
            self.assertEqual(proxy_source.render_client('10.0.0.5','8.8.8.8'),'10.0.0.5')
        with patch.dict(os.environ,{'RENDER':'true'}):
            self.assertEqual(proxy_source.render_client('10.0.0.5','8.8.8.8'),'8.8.8.8')
            self.assertEqual(proxy_source.render_client('9.9.9.9','8.8.8.8'),'9.9.9.9')
            for value in ('8.8.8.8, 9.9.9.9','invalid','127.0.0.1','10.0.0.1',''):
                self.assertEqual(proxy_source.render_client('10.0.0.5',value),'10.0.0.5')

if __name__=='__main__':unittest.main()
