"""从用户指定的本地游戏包读取攻略页面所需的原图。"""
import argparse
import io
import json
from pathlib import Path
import pickle
import zlib

ROOT=Path(__file__).resolve().parents[1]
class ResourceIndex(pickle.Unpickler):
    def find_class(self,module,name):
        raise ValueError("资源目录只能包含基础数据")

class GameArchive:
    def __init__(self,path):
        self.archive=path.open("rb")
        fmt,offset,key=self.archive.readline().split()
        if fmt != b"RPA-3.0":
            raise ValueError("请选择 The Pristine Cut 安装目录")
        self.key=int(key,16)
        self.archive.seek(int(offset,16))
        self.index=ResourceIndex(io.BytesIO(zlib.decompress(self.archive.read())),encoding="bytes").load()

    def load(self,name):
        data=bytearray()
        for start,length,prefix in self.index[name]:
            self.archive.seek(start ^ self.key)
            data+=prefix+self.archive.read((length ^ self.key)-len(prefix))
        return data

    def copy(self,name,target):
        target.parent.mkdir(exist_ok=True,parents=True)
        target.write_bytes(self.load(name))

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("game",type=Path,help="Slay the Princess 安装目录或 archive.rpa 路径")
    options=parser.parse_args()
    path=options.game
    if path.is_dir():
        path=path/"game"/"archive.rpa"
    archive=GameArchive(path)
    catalog=json.loads((ROOT/'src/data/gallery.json').read_text('utf8'))
    out=ROOT/'public/game'
    images=0
    for entry in catalog:
        key=entry['key']
        base=f'images/_gallery/_{key}/'
        for i in range(1,len(entry['cells'])+1):
            stem=f'{key}_{i}'
            archive.copy(base+f'big/{stem}.jpg',out/'full'/f'{stem}.jpg')
            archive.copy(base+f'thumb/{stem}_thumb_idle.png',out/'thumb'/f'{stem}.png')
            images+=1
    art=json.loads((ROOT/'tools/art.json').read_text('utf8'))
    for name,source in art.items():
        archive.copy(source,out/name)
    archive.archive.close()
    print(f'画廊 {images} 格，插图 {len(art)} 幅')

if __name__=="__main__":
    main()
