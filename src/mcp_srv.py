from fastmcp import FastMCP

mcp = FastMCP("Bookstore MCP Server")

@mcp.tool
def query_inventory(bookname: str) -> int:
    """查询图书库存
    
    Args:
        bookname: 所要查询的图书名字
    
    Returns:
        图书的库存数量，如果没有查到 bookname 所对应的图书，则返回 0
    """
    inventories = {
        "局外人": 1,
        "罪与罚": 2
    }
    return inventories[bookname] if bookname in inventories else 0

if __name__ == "__main__":
    mcp.run()