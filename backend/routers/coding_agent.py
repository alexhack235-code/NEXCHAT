# -*- coding: utf-8 -*-
"""
FastAPI Router for NEX-CODER 3.8 HIGH Autonomous Coding Engine.
Endpoints for compile-time verification, workspace symbol lookup, AST mapping,
atomic file patching, test suite execution, and recursive self-healing.
"""

import asyncio
import os
from typing import Optional, List, Dict, Any
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

try:
    from ..coding_agent import coding_agent
    from ..tools_engine import execute_tool, list_registered_tools, resolve_workspace_path
except ImportError:
    from coding_agent import coding_agent
    from tools_engine import execute_tool, list_registered_tools, resolve_workspace_path


def require_local_dev_tools():
    if os.getenv("NEXIUM_ENABLE_LOCAL_DEV_TOOLS", "").strip() != "1":
        raise HTTPException(
            status_code=403,
            detail="Local dev tools are disabled. Set NEXIUM_ENABLE_LOCAL_DEV_TOOLS=1 to enable."
        )


router = APIRouter(dependencies=[Depends(require_local_dev_tools)])

class VerifyCodeRequest(BaseModel):
    code: str = Field(..., description="Source code to verify")
    language: str = Field(default="python", description="Language: python, typescript, javascript, cpp, rust")

class SymbolSearchRequest(BaseModel):
    query: str = Field(..., description="Symbol name or pattern to search")
    max_results: int = Field(default=25, ge=1, le=100)

class PatchFileRequest(BaseModel):
    file_path: str = Field(..., description="Target file path")
    target_chunk: str = Field(..., description="Existing chunk to replace")
    replacement_chunk: str = Field(..., description="New replacement chunk")

class TestSuiteRequest(BaseModel):
    test_target: Optional[str] = Field(default=None, description="Test folder or file (default: backend/tests)")

class AstMapRequest(BaseModel):
    file_path: str = Field(..., description="Relative or absolute file path to map")

class UE5ValidateRequest(BaseModel):
    code: str = Field(..., description="Unreal Engine 5 C++ header or source code")
    class_name: Optional[str] = Field(default=None)

class AutoCycleRequest(BaseModel):
    task: str = Field(..., description="Software engineering task prompt")
    target_file: Optional[str] = Field(default=None, description="Optional target file path")
    code_payload: Optional[str] = Field(default=None, description="Optional code snippet to verify and repair")
    language: str = Field(default="python")
    run_tests: bool = Field(default=True)

class ProjectMemoryRequest(BaseModel):
    action: str = Field(..., description="get | set | list | clear")
    key: Optional[str] = Field(default=None)
    value: Optional[Any] = Field(default=None)

@router.get("/coder/status")
async def get_coder_status():
    """Returns status of autonomous coding engine, tools, and workspace memory."""
    all_tools = list_registered_tools()
    mem_res = await asyncio.to_thread(execute_tool, "project_memory", action="list")
    diff_res = await asyncio.to_thread(execute_tool, "git_diff", max_chars=500)
    return {
        "status": "ONLINE",
        "engine": "NEX-CODER 3.8 HIGH",
        "registered_tools_count": len(all_tools),
        "coding_tools": [
            "compile_and_verify", "symbol_search", "patch_file",
            "run_tests", "project_memory", "ast_map", "git_diff", "ue5_validator"
        ],
        "workspace_memory_keys": list(mem_res.get("memory", {}).keys()),
        "git_status": {
            "changed_files_count": diff_res.get("changed_files_count", 0),
            "changed_files": diff_res.get("changed_files", [])
        }
    }

@router.post("/coder/verify")
async def verify_code(req: VerifyCodeRequest):
    """Compile and verify code syntax, delimiters, and AST integrity."""
    return await asyncio.to_thread(coding_agent.verify_code, req.code, language=req.language)

@router.post("/coder/symbol-search")
async def symbol_search(req: SymbolSearchRequest):
    """Search workspace symbol table for classes, functions, structs, and interfaces."""
    return await asyncio.to_thread(execute_tool, "symbol_search", query=req.query, max_results=req.max_results)

@router.post("/coder/patch")
async def patch_file(req: PatchFileRequest):
    """Apply an atomic search-and-replace chunk patch without rewriting whole files."""
    try:
        confined_path = resolve_workspace_path(req.file_path)
    except ValueError as e:
        raise HTTPException(status_code=403, detail=str(e))
    res = await asyncio.to_thread(
        execute_tool,
        "patch_file",
        file_path=confined_path,
        target_chunk=req.target_chunk,
        replacement_chunk=req.replacement_chunk,
    )
    if not res.get("success"):
        raise HTTPException(status_code=400, detail=res.get("error", "Patch failed"))
    return res

@router.post("/coder/test")
async def run_tests(req: TestSuiteRequest):
    """Execute project test suites and return parsed exit summaries."""
    confined_target = None
    if req.test_target:
        if req.test_target.strip().startswith("-"):
            raise HTTPException(status_code=400, detail="Invalid test target")
        try:
            confined_target = resolve_workspace_path(req.test_target)
        except ValueError as e:
            raise HTTPException(status_code=403, detail=str(e))
    return await asyncio.to_thread(execute_tool, "run_tests", test_target=confined_target)

@router.post("/coder/ast-map")
async def get_ast_map(req: AstMapRequest):
    """Extract structural AST outline (classes, methods, docstrings, imports) of a file."""
    try:
        confined_path = resolve_workspace_path(req.file_path)
    except ValueError as e:
        raise HTTPException(status_code=403, detail=str(e))
    res = await asyncio.to_thread(execute_tool, "ast_map", file_path=confined_path)
    if not res.get("success"):
        raise HTTPException(status_code=404, detail=res.get("error", "AST map failed"))
    return res

@router.get("/coder/git-diff")
async def get_git_diff(cached: bool = False):
    """Get current git diff and changed files in the workspace."""
    return await asyncio.to_thread(execute_tool, "git_diff", cached=cached)

@router.post("/coder/ue5-validate")
async def validate_ue5(req: UE5ValidateRequest):
    """Validate Unreal Engine 5 C++ character, rig, or animation architecture rules."""
    return await asyncio.to_thread(execute_tool, "ue5_validator", code=req.code, class_name=req.class_name)

@router.post("/coder/auto-cycle")
async def run_autonomous_cycle(req: AutoCycleRequest):
    """Execute end-to-end autonomous coding cycle (discovery -> verify -> self-heal -> test -> persist)."""
    confined_target = None
    if req.target_file:
        try:
            confined_target = resolve_workspace_path(req.target_file)
        except ValueError as e:
            raise HTTPException(status_code=403, detail=str(e))
    return await asyncio.to_thread(
        coding_agent.execute_autonomous_cycle,
        task=req.task,
        target_file=confined_target,
        code_payload=req.code_payload,
        language=req.language,
        run_tests=req.run_tests,
    )

@router.post("/coder/memory")
async def manage_project_memory(req: ProjectMemoryRequest):
    """Manage long-term project knowledge and memory key-values across sessions."""
    return await asyncio.to_thread(execute_tool, "project_memory", action=req.action, key=req.key, value=req.value)
